// The no-key checks (packages/pdf-to-epub/test/checks) on every corpus document. Each PDF is
// converted fresh by the working tree, in the process that checks it (this one, or with --jobs
// above 1 a child of this script per document), so the bleed check can see the converter's float
// crops; the EPUB and report are written where the scorers read them.
//
//   node bench/pdf/checks.mts [--suite books,papers,langs,articles] [--only id,id] [--jobs N]
//        [--and-forced]
//   node --import ./bench/pdf/papers/force-register.mjs bench/pdf/checks.mts --suite papers --forced
//
//   --jobs N      convert N documents at once, each in its own child process (default: cores
//                 minus one, or CONVERT_JOBS; see bench/pdf/pool.mts for the memory guard).
//                 --jobs 1 converts in this process, one after another, as before.
//   --and-forced  also run the forced papers (as the second command above does), in the same pool
//
//   books     bench/pdf/corpus.json        → bench/.work/pdf/ours/<id>.epub
//   papers    bench/pdf/papers/corpus.json → bench/.work/pdf/papers/ours[-forced]/<id>.epub
//   langs     bench/pdf/langs/corpus.json  → bench/.work/pdf/langs/ours-{default,cmaps}/<id>.epub
//   articles  html-to-epub's EPUBs in bench/.cache/articles/ours (checked as they are; EPUB-side only)
//
// Reads the PDFs from bench/.cache/pdf; writes to this checkout's bench/.work/pdf (or BENCH_WORK,
// bench/pdf/work.mts). Writes bench/.work/pdf/checks/<suite>.json: per document, counts per check and the findings.
// Documents whose PDF is missing are skipped.

import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { pdfjsExtractor } from "../../packages/pdf-to-epub/src/extract/pdfjs.ts";
import { tally } from "../../packages/pdf-to-epub/test/checks/checks.ts";
import {
  checkEpub,
  convertAndCheck,
  type Findings,
} from "../../packages/pdf-to-epub/test/checks/run.ts";
import { jobsFrom, pool } from "./pool.mts";
import { work } from "./work.mts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const args = process.argv.slice(2);
const opt = (f: string) => (args.includes(f) ? args[args.indexOf(f) + 1] : undefined);
const suites = (opt("--suite") ?? "books,papers,langs,articles").split(",");
const only = opt("--only")?.split(",");
const forced = args.includes("--forced");
const andForced = args.includes("--and-forced");
const jobs = jobsFrom(args);
/** Child mode (set by the pool): convert one unit, "<file>|<conv>|<id>", and write its row. */
const unitArg = opt("--unit");
const rowOut = opt("--row-out");

interface Row {
  id: string;
  conv: string;
  gaveUp?: string;
  ms?: number;
  counts?: Record<string, number>;
  findings?: Findings;
}

const pdfjsRoot = dirname(
  createRequire(join(root, "packages/pdf-to-epub/package.json")).resolve("pdfjs-dist/package.json"),
);

interface Unit {
  /** The checks file the row goes to (bench/.work/pdf/checks/<file>.json). */
  file: string;
  conv: string;
  id: string;
  pdfPath: string;
  outDir: string;
  /** Needs the force hooks (bench/pdf/papers/force-register.mjs) loaded. */
  forced: boolean;
  extractor?: "default" | "cmaps";
}

/** Every PDF conversion asked for, in the order the serial run did them. */
function units(): Unit[] {
  const u: Unit[] = [];
  const add = (
    file: string,
    conv: string,
    docs: Array<{ id: string; file: string }>,
    outDir: string,
    extra: Partial<Unit> = {},
  ) => {
    mkdirSync(outDir, { recursive: true });
    for (const d of docs) {
      if (only && !only.includes(d.id)) continue;
      const pdfPath = join(root, d.file);
      if (!existsSync(pdfPath)) continue;
      u.push({ file, conv, id: d.id, pdfPath, outDir, forced: false, ...extra });
    }
  };
  if (suites.includes("books") && !forced) {
    const c = JSON.parse(readFileSync(join(root, "bench/pdf/corpus.json"), "utf8")) as {
      books: Array<{ id: string; file: string }>;
    };
    add("books", "ours", c.books, join(work, "ours"));
  }
  if (suites.includes("papers")) {
    const c = JSON.parse(readFileSync(join(root, "bench/pdf/papers/corpus.json"), "utf8")) as {
      papers: Array<{ id: string }>;
    };
    const docs = c.papers.map((p) => ({
      id: p.id,
      file: `bench/.cache/pdf/papers/corpus/${p.id}.pdf`,
    }));
    for (const conv of forced ? ["ours-forced"] : andForced ? ["ours", "ours-forced"] : ["ours"])
      add(`papers-${conv}`, conv, docs, join(work, "papers", conv), {
        forced: conv === "ours-forced",
      });
  }
  if (suites.includes("langs") && !forced) {
    const c = JSON.parse(readFileSync(join(root, "bench/pdf/langs/corpus.json"), "utf8")) as {
      books: Array<{ id: string; file: string }>;
    };
    add("langs", "ours-default", c.books, join(work, "langs/ours-default"), {
      extractor: "default",
    });
    add("langs", "ours-cmaps", c.books, join(work, "langs/ours-cmaps"), { extractor: "cmaps" });
  }
  return u;
}

/** Converts one unit in this process (the hooks must be loaded for a forced one). */
async function convertHere(d: Unit): Promise<Row> {
  const options: Parameters<typeof convertAndCheck>[1] =
    d.extractor === "default"
      ? { extractor: pdfjsExtractor({}) }
      : d.extractor === "cmaps"
        ? {
            extractor: pdfjsExtractor({
              cMapUrl: `${join(pdfjsRoot, "cmaps")}/`,
              standardFontDataUrl: `${join(pdfjsRoot, "standard_fonts")}/`,
            }),
          }
        : {};
  const pdf = new Uint8Array(readFileSync(d.pdfPath));
  try {
    const r = await convertAndCheck(pdf, options);
    writeFileSync(
      join(d.outDir, `${d.id}.report.json`),
      JSON.stringify(
        { ...r.result.report, totalMs: r.ms, gaveUp: r.result.gaveUp ?? null },
        null,
        2,
      ),
    );
    if (r.result.epub && !r.result.gaveUp)
      writeFileSync(join(d.outDir, `${d.id}.epub`), r.result.epub);
    const row: Row = { id: d.id, conv: d.conv, ms: r.ms };
    if (r.result.gaveUp) row.gaveUp = r.result.gaveUp.code;
    if (r.findings) {
      row.findings = r.findings;
      row.counts = tally(r.findings) as Record<string, number>;
    }
    return row;
  } catch (e) {
    return { id: d.id, conv: d.conv, gaveUp: `crash: ${String(e).slice(0, 200)}` };
  }
}

const unitKey = (d: Unit) => `${d.file}|${d.conv}|${d.id}`;

/** Converts one unit in a child process of this script (with the hooks when it is forced). */
function convertInChild(d: Unit, tmp: string): Promise<Row> {
  const out = join(tmp, `${d.file}-${d.conv}-${d.id}.json`);
  const pre = d.forced
    ? ["--no-deprecation", "--import", join(root, "bench/pdf/papers/force-register.mjs")]
    : [];
  const suite = d.file.split("-")[0] as string;
  const argv = [...pre, fileURLToPath(import.meta.url), "--suite", suite, "--only", d.id];
  if (d.forced) argv.push("--forced");
  argv.push("--unit", unitKey(d), "--row-out", out, "--jobs", "1");
  return new Promise((resolve) => {
    const child = spawn(process.execPath, argv, {
      cwd: root,
      stdio: ["ignore", "ignore", "inherit"],
    });
    child.on("close", (code, signal) => {
      if (existsSync(out)) resolve(JSON.parse(readFileSync(out, "utf8")) as Row);
      else resolve({ id: d.id, conv: d.conv, gaveUp: `crash: child exit ${code ?? signal}` });
    });
  });
}

const show = (row: Row) =>
  row.gaveUp?.startsWith("crash")
    ? `${row.conv} ${row.id}: ${row.gaveUp.replace(/^crash: /, "crash ")}`
    : `${row.conv} ${row.id}: ${row.gaveUp ? `gave up (${row.gaveUp})` : summary(row.counts)}`;

const summary = (c?: Record<string, number>) =>
  c
    ? Object.entries(c)
        .filter(([, n]) => n)
        .map(([k, n]) => `${k} ${n}`)
        .join(", ") || "clean"
    : "-";

const out = join(work, "checks");
mkdirSync(out, { recursive: true });
const save = (name: string, rows: Row[]) => {
  const file = join(out, `${name}.json`);
  // With --only, keep the other documents' rows.
  const prev: Row[] = only && existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).rows : [];
  const keep = prev.filter((p) => !rows.some((r) => r.id === p.id && r.conv === p.conv));
  writeFileSync(
    file,
    `${JSON.stringify({ generated: new Date().toISOString(), rows: [...keep, ...rows] }, null, 1)}\n`,
  );
};

if (unitArg && rowOut) {
  // Child mode: one conversion, the row to a file for the parent.
  const d = units().find((u) => unitKey(u) === unitArg);
  if (!d) throw new Error(`checks: no unit ${unitArg}`);
  writeFileSync(rowOut, JSON.stringify(await convertHere(d)));
  process.exit(0);
}

{
  const todo = units();
  const tmp = mkdtempSync(join(tmpdir(), "checks-"));
  let rows: Row[];
  try {
    // One at a time in this process (as before), except a forced unit when the hooks are not
    // loaded here; with more jobs, every unit in its own child.
    rows =
      jobs === 1
        ? await pool(todo, 1, async (d) => {
            const row = d.forced === forced ? await convertHere(d) : await convertInChild(d, tmp);
            console.log(show(row));
            return row;
          })
        : await pool(todo, jobs, async (d) => {
            const row = await convertInChild(d, tmp);
            console.log(show(row));
            return row;
          });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  // Saved in unit order, so the files read the same whatever order the jobs finished in.
  const files = [
    ...(suites.includes("books") && !forced ? ["books"] : []),
    ...(suites.includes("papers") && !forced ? ["papers-ours"] : []),
    ...(suites.includes("papers") && (forced || andForced) ? ["papers-ours-forced"] : []),
    ...(suites.includes("langs") && !forced ? ["langs"] : []),
  ];
  for (const f of files)
    save(
      f,
      rows.filter((_, i) => todo[i]?.file === f),
    );
}
if (suites.includes("articles") && !forced) {
  const dir = join(root, "bench/.cache/articles/ours");
  const rows: Row[] = [];
  if (existsSync(dir))
    for (const f of readdirSync(dir)
      .filter((f) => f.endsWith(".epub"))
      .sort()) {
      const id = f.replace(/\.epub$/, "");
      if (only && !only.includes(id)) continue;
      const findings = await checkEpub(new Uint8Array(readFileSync(join(dir, f))));
      const counts = tally(findings) as Record<string, number>;
      rows.push({ id, conv: "html-to-epub", findings, counts });
      console.log(`articles ${id}: ${summary(counts)}`);
    }
  save("articles", rows);
}
