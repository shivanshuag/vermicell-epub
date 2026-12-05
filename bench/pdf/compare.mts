// The comparison: every corpus book through our converter with each extractor (pdf.js,
// LiteParse with pdf.js for document facts, LiteParse alone, EdgeParse with pdf.js), all scored by score.mts and checked by EPUBCheck.
//
//   node bench/pdf/compare.mts [--skip-convert] [--only frankenstein,poincare]
//
// Each conversion runs in its own Node process (packages/pdf-to-epub/scripts/convert.mts), so
// time and peak RSS are per book. Writes bench/.cache/pdf/compare/<converter>/<id>.epub and
// .report.json, then bench/.cache/pdf/compare/results.json and results.md.

import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { type Score, scoreEpub, timing } from "./score.mts";

const run = promisify(execFile);
const root = fileURLToPath(new URL("../../", import.meta.url));
const cache = join(root, "bench/.cache/pdf");
const outDir = join(cache, "compare");
const args = process.argv.slice(2);
const skipConvert = args.includes("--skip-convert");
const only = args.includes("--only") ? args[args.indexOf("--only") + 1]?.split(",") : undefined;

const corpus = JSON.parse(readFileSync(join(root, "bench/pdf/corpus.json"), "utf8")) as {
  books: Array<{ id: string; pages: number }>;
};
const books = corpus.books.filter((b) => !only || only.includes(b.id));

const OURS: Array<{ conv: string; extractor: string; note: string }> = [
  { conv: "ours-pdfjs", extractor: "pdfjs", note: "pdf.js (the default)" },
  { conv: "ours-liteparse", extractor: "liteparse", note: "LiteParse text, pdf.js facts" },
  { conv: "ours-liteparse-alone", extractor: "liteparse-alone", note: "LiteParse only" },
  { conv: "ours-edgeparse", extractor: "edgeparse", note: "EdgeParse text, pdf.js facts" },
];
const BASELINES: string[] = [];

interface Row {
  score: Score;
  epub?: string;
  epubcheckErrors?: number;
  gaveUp?: string;
  ms?: number;
  peakMB?: number;
}

// ---------------------------------------------------------------------------------------------
// 1. Our conversions, one process each, in sequence so timings don't compete.

const convertScript = join(root, "packages/pdf-to-epub/scripts/convert.mts");
if (!skipConvert) {
  for (const { conv, extractor } of OURS) {
    mkdirSync(join(outDir, conv), { recursive: true });
    for (const { id } of books) {
      const pdf = join(cache, "corpus", `${id}.pdf`);
      const epub = join(outDir, conv, `${id}.epub`);
      const report = join(outDir, conv, `${id}.report.json`);
      let status = "ok";
      try {
        await run("node", [convertScript, pdf, epub, report, "--extractor", extractor], {
          maxBuffer: 64 << 20,
        });
      } catch (err) {
        const e = err as { code?: number; stderr?: string };
        status = e.code === 2 ? "gave up" : `failed: ${e.stderr?.split("\n").slice(-3).join(" ")}`;
        if (e.code !== 2) writeFileSync(report, JSON.stringify({ crashed: status }));
      }
      console.error(`${conv.padEnd(22)} ${id.padEnd(16)} ${status}`);
    }
  }
}

// ---------------------------------------------------------------------------------------------
// 2. EPUBCheck on every EPUB (ERROR + FATAL lines of the quiet output), four at a time.

const jar = join(cache, "../epubcheck/epubcheck-5.4.0/epubcheck.jar");
const java = existsSync("/usr/lib/jvm/java-17-openjdk-amd64/bin/java")
  ? "/usr/lib/jvm/java-17-openjdk-amd64/bin/java"
  : "java";
async function epubcheckErrors(file: string): Promise<number> {
  let out = "";
  try {
    const r = await run(java, ["-jar", jar, "-q", file], { maxBuffer: 64 << 20 });
    out = r.stdout + r.stderr;
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string };
    out = (e.stdout ?? "") + (e.stderr ?? "");
  }
  return out.split("\n").filter((l) => /^(ERROR|FATAL)/.test(l)).length;
}

const epubOf = (conv: string, id: string) =>
  conv.startsWith("ours-")
    ? join(outDir, conv, `${id}.epub`)
    : join(cache, "baseline", conv, `${id}.epub`);

const convs = [...OURS.map((o) => o.conv), ...BASELINES];
const checks = new Map<string, number>();
const queue = convs.flatMap((conv) =>
  books.map(({ id }) => epubOf(conv, id)).filter((f) => existsSync(f)),
);
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let f = queue.shift(); f; f = queue.shift()) checks.set(f, await epubcheckErrors(f));
  }),
);

// ---------------------------------------------------------------------------------------------
// 3. Scores.

const results: Record<string, Record<string, Row>> = {};
for (const conv of convs) {
  results[conv] = {};
  for (const { id } of books) {
    const file = epubOf(conv, id);
    let time: { ms?: number; peakMB?: number; gaveUp?: boolean } = {};
    let gaveUp: string | undefined;
    if (conv.startsWith("ours-")) {
      const rp = join(outDir, conv, `${id}.report.json`);
      if (existsSync(rp)) {
        const r = JSON.parse(readFileSync(rp, "utf8")) as {
          totalMs?: number;
          peakRssBytes?: number;
          gaveUp?: { code: string; message: string };
          crashed?: string;
        };
        gaveUp = r.gaveUp ? `${r.gaveUp.code}: ${r.gaveUp.message}` : r.crashed;
        time = {
          ms: r.totalMs,
          peakMB: r.peakRssBytes ? Math.round(r.peakRssBytes / 1048576) : undefined,
          gaveUp: !!gaveUp,
        };
      }
      // A stale EPUB from an earlier run must not count when this run gave up.
    } else {
      time = timing(conv, id);
      if (time.gaveUp) gaveUp = "no EPUB";
    }
    const exists = existsSync(file) && !time.gaveUp;
    results[conv][id] = {
      score: scoreEpub(id, exists ? file : undefined, time),
      epub: exists ? file.slice(root.length) : undefined,
      epubcheckErrors: exists ? checks.get(file) : undefined,
      gaveUp,
      ms: time.ms,
      peakMB: time.peakMB,
    };
  }
}

const java_version = (() => {
  try {
    return execFileSync(java, ["-version"], { encoding: "utf8", stdio: "pipe" }).trim();
  } catch (e) {
    return String((e as { stderr?: string }).stderr ?? "").split("\n")[0];
  }
})();
writeFileSync(
  join(outDir, "results.json"),
  JSON.stringify(
    {
      generated: new Date().toISOString(),
      node: process.version,
      epubcheck: "5.4.0",
      java: java_version.split("\n")[0],
      converters: [...OURS.map((o) => ({ id: o.conv, note: o.note }))],
      books: books.map((b) => ({ id: b.id, pages: b.pages })),
      results,
    },
    null,
    1,
  ),
);

// ---------------------------------------------------------------------------------------------
// 4. A readable table.

const frac = (a?: number, b?: number) => (b ? `${a}/${b}` : "–");
const cell = (r: Row): string[] => {
  const s = r.score;
  if (!s.chapters) {
    const g = r.gaveUp ?? (s.giveUp ? "gave up" : "");
    // A book the truth says to give up on, converted anyway, has nothing to score.
    return [
      g ? `gave up${r.gaveUp ? ` (${r.gaveUp.split(":")[0]})` : ""}` : "converted (should give up)",
    ];
  }
  const c = s.contents === "n/a" || !s.contents ? "–" : frac(s.contents.resolved, s.contents.links);
  return [
    frac(s.chapters.found, s.chapters.of),
    String(s.heads ?? "–"),
    String(s.pageNumbers ?? "–"),
    frac(s.paragraphs?.intact, s.paragraphs?.of),
    frac(s.hyphens?.right, s.hyphens?.of),
    frac(s.verse?.right, s.verse?.of),
    s.footnotes?.of ? `${s.footnotes.popups}/${s.footnotes.of}` : "–",
    c,
    String(s.deadLinks ?? "–"),
    s.cover === "n/a" ? "–" : s.cover ? "yes" : "no",
    String(r.epubcheckErrors ?? "–"),
  ];
};
const ms = (r: Row) =>
  `${r.ms !== undefined ? `${(r.ms / 1000).toFixed(1)} s` : "–"}${r.peakMB ? ` / ${r.peakMB} MB` : ""}`;

let md = `# Comparison\n\nGenerated ${new Date().toISOString()} by \`node bench/pdf/compare.mts\` (Node ${process.version}).\n\n`;
md +=
  "Columns: chapters found / in truth; running heads left in; page numbers left in; sampled paragraphs intact; hyphen joins right; verse samples right; footnotes linked as pop-ups / in truth; contents links that resolve; dead links; cover; EPUBCheck ERROR+FATAL; time / peak RSS (ours: one Node process per book).\n\n";
md += "Converters:\n\n";
for (const o of OURS) md += `- **${o.conv}**: ${o.note}\n`;
md += "\n";
const header =
  "| converter | chapters | heads | page nos | paragraphs | hyphens | verse | notes | contents | dead | cover | epubcheck | time / memory |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|\n";
for (const { id, pages } of books) {
  md += `## ${id} (${pages} pages)\n\n${header}`;
  for (const conv of convs) {
    const r = results[conv]?.[id];
    if (!r) continue;
    const c = cell(r);
    const cols = c.length === 1 ? [c[0], ...Array(10).fill("")] : c;
    md += `| ${conv} | ${cols.join(" | ")} | ${ms(r)} |\n`;
  }
  md += "\n";
}
md +=
  "## Totals\n\n| converter | books converted | chapters | paragraphs | hyphens | verse | notes | EPUBCheck errors | total time |\n|---|---|---|---|---|---|---|---|---|\n";
for (const conv of convs) {
  const rows = books.map((b) => results[conv]?.[b.id]).filter((r): r is Row => !!r);
  const sum = (f: (s: Score) => [number, number] | undefined) => {
    let a = 0;
    let b = 0;
    for (const r of rows) {
      const v = f(r.score);
      if (v) {
        a += v[0];
        b += v[1];
      }
    }
    return `${a}/${b}`;
  };
  const truthOf = (id: string) =>
    JSON.parse(readFileSync(join(root, "bench/pdf/truth", `${id}.json`), "utf8")) as {
      giveUp?: boolean;
      chapters?: unknown[];
      paragraphs?: unknown[];
      dropCaps?: { firstParagraphs: unknown[] };
      hyphens?: unknown[];
      verse?: unknown[];
      footnotes?: { count: number };
    };
  // Books the converter gave up on (wrongly) count as zero of the truth.
  const missed = (pick: (t: ReturnType<typeof truthOf>) => number) =>
    books
      .filter((b) => !results[conv]?.[b.id]?.score.chapters)
      .reduce((n, b) => n + (truthOf(b.id).giveUp ? 0 : pick(truthOf(b.id))), 0);
  const total = (
    f: (s: Score) => [number, number] | undefined,
    pick: (t: ReturnType<typeof truthOf>) => number,
  ) => {
    const [a, b] = sum(f).split("/").map(Number);
    return `${a}/${(b ?? 0) + missed(pick)}`;
  };
  const converted = rows.filter((r) => r.score.chapters).length;
  const shouldGiveUp = books.filter((b) => truthOf(b.id).giveUp);
  const rightGiveUps = shouldGiveUp.filter((b) => results[conv]?.[b.id]?.score.giveUp).length;
  const errors = rows.reduce((n, r) => n + (r.epubcheckErrors ?? 0), 0);
  const time = rows.reduce((n, r) => n + (r.ms ?? 0), 0);
  md += `| ${conv} | ${converted}/${books.length - shouldGiveUp.length} (+${rightGiveUps}/${shouldGiveUp.length} right give-up) | ${total(
    (s) => s.chapters && [s.chapters.found, s.chapters.of],
    (t) => t.chapters?.length ?? 0,
  )} | ${total(
    (s) => s.paragraphs && [s.paragraphs.intact, s.paragraphs.of],
    (t) => (t.paragraphs?.length ?? 0) + (t.dropCaps?.firstParagraphs.length ?? 0),
  )} | ${total(
    (s) => s.hyphens && [s.hyphens.right, s.hyphens.of],
    (t) => t.hyphens?.length ?? 0,
  )} | ${total(
    (s) => s.verse && [s.verse.right, s.verse.of],
    (t) => t.verse?.length ?? 0,
  )} | ${total(
    (s) => s.footnotes && [s.footnotes.popups, s.footnotes.of],
    (t) => t.footnotes?.count ?? 0,
  )} | ${errors} | ${(time / 1000).toFixed(1)} s |\n`;
}
const gaveUps = convs.flatMap((conv) =>
  books
    .map((b) => [b.id, results[conv]?.[b.id]] as const)
    .filter(([, r]) => r?.gaveUp && r.gaveUp !== "no EPUB")
    .map(([id, r]) => `- ${conv} / ${id}: ${r?.gaveUp}`),
);
if (gaveUps.length) md += `\n## Give-ups\n\n${gaveUps.join("\n")}\n`;
writeFileSync(join(outDir, "results.md"), md);
console.log(md);
