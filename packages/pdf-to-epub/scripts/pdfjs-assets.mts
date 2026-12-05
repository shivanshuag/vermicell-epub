// Copies the pdf.js data files a browser build needs into this package's assets/pdfjs/: the
// packed CMaps (cmaps/*.bcmap), the Foxit Type 1 standard fonts (standard_fonts/*.pfb) and the
// image decoders (wasm/*.wasm), each folder with the licence files that come with it.
//
//   node packages/pdf-to-epub/scripts/pdfjs-assets.mts           copy (after a pdfjs-dist update)
//   node packages/pdf-to-epub/scripts/pdfjs-assets.mts --check   exit 1 when the copies differ
//
// They live inside the package so that `new URL("../../assets/pdfjs/…", import.meta.url)` in
// src/extract/pdfjs.ts (and the same path from dist/extract/pdfjs.js) finds them whatever the
// node_modules layout, and bundlers that follow that pattern copy them. Node reads the files
// from the installed pdfjs-dist instead. pdfjs-dist is pinned to one version so the decoders
// always match the pdf.js code that loads them; test/pdfjs-assets.test.ts runs the check.

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const assetsDir = join(here, "..", "assets", "pdfjs");

/** The folders and the files of each that are copied. */
const PICK: Record<string, (name: string) => boolean> = {
  cmaps: (n) => n.endsWith(".bcmap") || n === "LICENSE",
  standard_fonts: (n) => n.endsWith(".pfb") || n === "LICENSE_FOXIT",
  wasm: (n) => n.endsWith(".wasm") || n.startsWith("LICENSE"),
};

function pdfjsRoot(): string {
  return dirname(fileURLToPath(import.meta.resolve("pdfjs-dist/package.json")));
}

/** Every file to copy: [source, destination]. */
export function assetPlan(): Array<[string, string]> {
  const root = pdfjsRoot();
  const plan: Array<[string, string]> = [];
  for (const [dir, pick] of Object.entries(PICK))
    for (const name of readdirSync(join(root, dir)).filter(pick).sort())
      plan.push([join(root, dir, name), join(assetsDir, dir, name)]);
  return plan;
}

/** Files missing, changed or left over in assets/pdfjs (empty when it matches pdfjs-dist). */
export function assetDiff(): string[] {
  const plan = assetPlan();
  const wanted = new Set(plan.map(([, to]) => to));
  const diff: string[] = [];
  for (const [from, to] of plan) {
    if (!existsSync(to)) diff.push(`missing ${to}`);
    else if (!readFileSync(from).equals(readFileSync(to))) diff.push(`changed ${to}`);
  }
  if (existsSync(assetsDir))
    for (const dir of readdirSync(assetsDir))
      for (const name of readdirSync(join(assetsDir, dir)))
        if (!wanted.has(join(assetsDir, dir, name)))
          diff.push(`extra ${join(assetsDir, dir, name)}`);
  return diff;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--check")) {
    const diff = assetDiff();
    for (const d of diff) console.error(d);
    if (diff.length) {
      console.error("assets/pdfjs is out of date: run node scripts/pdfjs-assets.mts");
      process.exit(1);
    }
    console.log("assets/pdfjs matches pdfjs-dist");
  } else {
    rmSync(assetsDir, { recursive: true, force: true });
    const plan = assetPlan();
    for (const [from, to] of plan) {
      mkdirSync(dirname(to), { recursive: true });
      copyFileSync(from, to);
    }
    console.log(`copied ${plan.length} files to ${assetsDir}`);
  }
}
