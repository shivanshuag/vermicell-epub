// The score floor: per-document scores from the three
// scorers and the no-key check counts, against the committed bench/pdf/scoreboard.json.
//
//   node bench/pdf/scoreboard.mts [--convert] [--quick] [--jobs N] [--write] [--json out.json]
//
//   --convert  convert every corpus PDF with the working tree first (bench/pdf/checks.mts, plus
//              the forced papers run), which also writes the check counts
//   --quick    only the quick tier (QUICK below, about 20 documents): convert and compare those.
//              SCOREBOARD=quick (the env the SCOREBOARD test passes on) does the same.
//   --jobs N   conversions at once (or CONVERT_JOBS=N; default cores minus one; bench/pdf/pool.mts).
//              The output is the same as with --jobs 1, which converts one by one in one process.
//   --write    save the current numbers as the new scoreboard (do it in the same commit as the
//              improvement that raised them)
//
// Without --write it lists every number that got worse (a score down, a count of bad things or
// of check findings up) and exits 1 if there is one. Documents whose files are missing are
// skipped. It reads the corpus
// from bench/.cache/pdf and writes to this checkout's bench/.work/pdf (BENCH_WORK; work.mts).

import { execFile, execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { jobsFrom } from "./pool.mts";
import { inputs as cache, work } from "./work.mts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const boardPath = join(root, "bench/pdf/scoreboard.json");
const args = process.argv.slice(2);
const jsonOut = args.includes("--json") ? args[args.indexOf("--json") + 1] : undefined;
/** Read saved scorer and check outputs from a folder instead of running the scorers. */
const from = args.includes("--from") ? args[args.indexOf("--from") + 1] : undefined;
const quick = args.includes("--quick") || process.env.SCOREBOARD === "quick";
const jobs = jobsFrom(args);

/**
 * The quick tier: a fixed set of documents, one or more of every kind in the board, chosen to
 * be cheap. Iterate on it; run the full board once at the end of a fix (it is the gate). The
 * same "0 worse" rule applies; a quick run compares only these. Chosen (2026-11, WP-S) by
 * what each one is the only cheap example of, leaving out the slowest conversions
 * (frankenstein, poincare, iclr-knob, revtex-transport, plos-llcl, hi-godan: each 20-60 s):
 *   books     dickinson (verse), hume (footnotes, prose), alice (novel, illustrations, chapters),
 *             pp-two-column (two-column book), arxiv-bambidrop (a paper as a book: maths, figures),
 *             scanned (a scan: the give-up)
 *   papers    ieee-dprtfl (IEEE, two columns), acm-hlsad (ACM sigconf), amsart-gibbs (maths,
 *             one column), acl-dropout (ACL, footnotes), long-swelancer (ICML, many tables),
 *             tricol-tidepools (three columns); each with the forced run too
 *   langs     zh-gb1-cmap (CJK needing CMaps), zh-wikisource (Traditional Chinese), ja-vertical
 *             (vertical text: the give-up), hi-typeset (Devanagari), hi-legacy (legacy-font Hindi:
 *             the broken-text give-up), ar-typeset (Arabic, right to left); both extractor runs
 *   articles  mdn-array-map (code), wp-tardigrade (Wikipedia: tables, references)
 */
export const QUICK = [
  "books/dickinson",
  "books/hume",
  "books/alice",
  "books/pp-two-column",
  "books/arxiv-bambidrop",
  "books/scanned",
  "papers/ieee-dprtfl",
  "papers/acm-hlsad",
  "papers/amsart-gibbs",
  "papers/acl-dropout",
  "papers/long-swelancer",
  "papers/tricol-tidepools",
  "langs/zh-gb1-cmap",
  "langs/zh-wikisource",
  "langs/ja-vertical",
  "langs/hi-typeset",
  "langs/hi-legacy",
  "langs/ar-typeset",
  "articles/mdn-array-map",
  "articles/wp-tardigrade",
];
/** Whether a board key ("papers/<id>/<conv>", "books/<id>", ...) is in the quick tier. */
export const inQuick = (doc: string) => QUICK.includes(doc.split("/").slice(0, 2).join("/"));

export interface Entry {
  score: Record<string, number>;
  checks: Record<string, number>;
}
export type Board = Record<string, Entry>;

/** Numbers where lower is better; everything else not ignored is higher-is-better. */
const LOWER = new Set([
  "heads",
  "pageNumbers",
  "deadLinks",
  "errors",
  "garbledPct",
  "compatPct",
  "orphansPer1k",
  "cjkSpacesPer1k",
  "headLines",
  "pageNums",
  "reversed",
]);
/** Same or it changed: a give-up decision. */
const SAME = new Set(["giveUp"]);
const IGNORE = new Set(["ms", "peakMB", "of", "links", "chars", "navItems", "warnings"]);

const round = (n: number) => Math.round(n * 10000) / 10000;

function flatten(o: unknown, prefix = "", out: Record<string, number> = {}) {
  if (o === null || o === undefined) return out;
  if (typeof o === "number") out[prefix] = round(o);
  else if (typeof o === "boolean") out[prefix] = o ? 1 : 0;
  else if (typeof o === "object" && !Array.isArray(o))
    for (const [k, v] of Object.entries(o)) {
      if (IGNORE.has(k)) continue;
      flatten(v, prefix ? `${prefix}.${k}` : k, out);
    }
  return out;
}
const leaf = (k: string) => k.split(".").pop() as string;

const node = (script: string, extra: string[] = [], pre: string[] = []) =>
  execFileSync(process.execPath, [...pre, join(root, script), ...extra], {
    cwd: root,
    stdio: ["ignore", "pipe", "inherit"],
    maxBuffer: 1 << 26,
  }).toString();
/** The same, without waiting: the three scorers run side by side when jobs > 1. */
const nodeAsync = (script: string, extra: string[] = []) =>
  promisify(execFile)(process.execPath, [join(root, script), ...extra], {
    cwd: root,
    maxBuffer: 1 << 26,
  }).then((r) => {
    process.stderr.write(r.stderr);
    return r.stdout;
  });

/** Runs the three scorers (books, papers, languages), side by side when jobs > 1. */
async function runScorers(booksJson: string) {
  const runs: Array<[string, string[]]> = [
    ["bench/pdf/score.mts", ["ours", "--epubcheck", "--json", booksJson]],
    ["bench/pdf/papers/score-papers.mts", []],
    ["bench/pdf/langs/score-langs.mts", []],
  ];
  if (jobs === 1) for (const [script, extra] of runs) node(script, extra);
  else await Promise.all(runs.map(([script, extra]) => nodeAsync(script, extra)));
}

export const booksJsonPath = () => join(tmpdir(), `scoreboard-books-${process.pid}.json`);

/** Reads the scorers' outputs (run them first, with runScorers, unless reading `dir`). */
export function current(dir = from): Board {
  const board: Board = {};
  const checksOf = (file: string) => {
    const p = join(dir ?? join(work, "checks"), `${file}.json`);
    if (!existsSync(p))
      return [] as Array<{ id: string; conv: string; counts?: Record<string, number> }>;
    return JSON.parse(readFileSync(p, "utf8")).rows as Array<{
      id: string;
      conv: string;
      counts?: Record<string, number>;
    }>;
  };
  const checks = new Map<string, Record<string, number>>();
  for (const r of checksOf("books")) checks.set(`books/${r.id}`, r.counts ?? {});
  for (const f of ["papers-ours", "papers-ours-forced"])
    for (const r of checksOf(f)) checks.set(`papers/${r.id}/${r.conv}`, r.counts ?? {});
  for (const r of checksOf("langs")) checks.set(`langs/${r.id}/${r.conv}`, r.counts ?? {});
  for (const r of checksOf("articles")) checks.set(`articles/${r.id}`, r.counts ?? {});

  // Books (bench/pdf/score.mts reads bench/.work/pdf/ours).
  const booksJson = dir ? join(dir, "score-books.json") : booksJsonPath();
  const books = JSON.parse(readFileSync(booksJson, "utf8")).ours as Record<string, unknown>;
  for (const [id, s] of Object.entries(books)) {
    if (!existsSync(join(cache, "corpus", `${id}.pdf`))) continue;
    board[`books/${id}`] = { score: flatten(s), checks: checks.get(`books/${id}`) ?? {} };
  }
  // Papers (score-papers.mts writes bench/.work/pdf/papers/results.json).
  const papers = JSON.parse(
    readFileSync(dir ? join(dir, "score-papers.json") : join(work, "papers/results.json"), "utf8"),
  ).results as Record<
    string,
    Record<
      string,
      {
        epub: boolean;
        summary?: { total: number; parts: Record<string, number> };
        epubcheck?: { errors: number };
      }
    >
  >;
  for (const [id, convs] of Object.entries(papers))
    for (const conv of ["ours", "ours-forced"]) {
      const s = convs[conv];
      if (!s || !existsSync(join(cache, "papers/corpus", `${id}.pdf`))) continue;
      board[`papers/${id}/${conv}`] = {
        score: s.summary
          ? flatten({
              total: s.summary.total,
              parts: s.summary.parts,
              epubcheck: { errors: s.epubcheck?.errors ?? 0 },
            })
          : { epub: 0 },
        checks: checks.get(`papers/${id}/${conv}`) ?? {},
      };
    }
  // Languages (score-langs.mts writes bench/.work/pdf/langs/results.json).
  const langs = JSON.parse(
    readFileSync(dir ? join(dir, "score-langs.json") : join(work, "langs/results.json"), "utf8"),
  ) as Record<string, Record<string, unknown>>;
  for (const [id, convs] of Object.entries(langs))
    for (const conv of ["ours-default", "ours-cmaps"]) {
      const s = convs[conv] as Record<string, unknown> | undefined;
      if (!s || !existsSync(join(cache, "langs/corpus", `${id}.pdf`))) continue;
      const { gaveUp, ...rest } = s;
      board[`langs/${id}/${conv}`] = {
        score: flatten({ ...rest, giveUp: !!gaveUp }),
        checks: checks.get(`langs/${id}/${conv}`) ?? {},
      };
    }
  for (const [k, c] of checks) if (k.startsWith("articles/")) board[k] = { score: {}, checks: c };
  return board;
}

export interface Change {
  doc: string;
  what: string;
  was: number;
  now: number;
}

/** Every number in `now` that is worse than in `floor` (and, separately, every better one). */
export function compare(floor: Board, now: Board): { worse: Change[]; better: Change[] } {
  const worse: Change[] = [];
  const better: Change[] = [];
  for (const [doc, f] of Object.entries(floor)) {
    const n = now[doc];
    if (!n) continue; // not present on this machine
    for (const [k, was] of Object.entries(f.score)) {
      const v = n.score[k];
      if (v === undefined) {
        worse.push({ doc, what: `score ${k} (gone)`, was, now: Number.NaN });
        continue;
      }
      const l = leaf(k);
      const d = v - was;
      if (Math.abs(d) < 1e-6) continue;
      const bad = SAME.has(l) ? true : LOWER.has(l) ? d > 0 : d < 0;
      (bad ? worse : better).push({ doc, what: `score ${k}`, was, now: v });
    }
    for (const [k, was] of Object.entries(f.checks)) {
      const v = n.checks[k] ?? 0;
      if (v !== was) (v > was ? worse : better).push({ doc, what: `check ${k}`, was, now: v });
    }
    for (const [k, v] of Object.entries(n.checks))
      if (!(k in f.checks) && v > 0) worse.push({ doc, what: `check ${k}`, was: 0, now: v });
  }
  return { worse, better };
}

if (import.meta.main) {
  const t0 = Date.now();
  if (quick && args.includes("--write"))
    throw new Error("--write needs the full board: run it without --quick");
  if (args.includes("--convert")) {
    const only = quick ? ["--only", QUICK.map((d) => d.split("/")[1]).join(",")] : [];
    if (jobs === 1) {
      node("bench/pdf/checks.mts", [...only, "--jobs", "1"]);
      node(
        "bench/pdf/checks.mts",
        ["--suite", "papers", "--forced", ...only, "--jobs", "1"],
        ["--no-deprecation", "--import", join(root, "bench/pdf/papers/force-register.mjs")],
      );
    } else node("bench/pdf/checks.mts", ["--and-forced", ...only, "--jobs", String(jobs)]);
  }
  const tConvert = Date.now();
  if (!from) await runScorers(booksJsonPath());
  const all = current();
  // A quick run compares only the quick tier (the other documents' files may be stale).
  const now = quick ? Object.fromEntries(Object.entries(all).filter(([doc]) => inQuick(doc))) : all;
  if (args.includes("--write")) {
    const sorted = Object.fromEntries(Object.entries(now).sort(([a], [b]) => a.localeCompare(b)));
    writeFileSync(boardPath, `${JSON.stringify(sorted, null, 1)}\n`);
    console.log(`wrote ${boardPath} (${Object.keys(now).length} documents)`);
  }
  const floor: Board = existsSync(boardPath) ? JSON.parse(readFileSync(boardPath, "utf8")) : {};
  const r = compare(floor, now);
  if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ ...r, now }, null, 1));
  for (const c of r.better) console.log(`better  ${c.doc}  ${c.what}  ${c.was} → ${c.now}`);
  for (const c of r.worse) console.log(`WORSE   ${c.doc}  ${c.what}  ${c.was} → ${c.now}`);
  console.log(
    `${r.worse.length} worse, ${r.better.length} better, ${Object.keys(now).length} documents${quick ? " (quick tier)" : ""}`,
  );
  console.log(
    `time: convert ${((tConvert - t0) / 1000).toFixed(0)} s, score ${((Date.now() - tConvert) / 1000).toFixed(0)} s, jobs ${jobs}`,
  );
  process.exit(r.worse.length ? 1 : 0);
}
