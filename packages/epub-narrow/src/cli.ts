#!/usr/bin/env node
// The command line (Node only; the package's `bin`):
//
//   epub-narrow in.epub out.epub [--size palma|move] [--json]
//
// Rewrites an EPUB for a narrow screen and prints what it changed (the whole report as JSON
// with --json). It behaves as the repository's scripts/narrow.mts.

import { readFile, writeFile } from "node:fs/promises";
import { MOVE, narrowEpub, PALMA } from "./index.ts";

const USAGE = "usage: epub-narrow in.epub out.epub [--size palma|move] [--json]";

async function main(args: string[]): Promise<number> {
  if (args.includes("--help") || args.includes("-h")) {
    console.log(USAGE);
    return 0;
  }
  const value = (f: string) => (args.includes(f) ? args[args.indexOf(f) + 1] : undefined);
  const [input, output] = args.filter(
    (a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--size"),
  );
  if (!input || !output) {
    console.error(USAGE);
    return 1;
  }
  const screen = value("--size") === "move" ? MOVE : PALMA;
  const { epub, report: r } = narrowEpub(new Uint8Array(await readFile(input)), { screen });
  await writeFile(output, epub);
  if (args.includes("--json")) console.log(JSON.stringify(r, null, 1));
  else
    console.log(
      `${input}: tables kept ${r.tables.kept}, as rows ${r.tables.rows}, unwrapped ${r.tables.unwrapped}; ` +
        `figures turned ${r.images.turned}, widened ${r.images.widened}, small kept ${r.images.smallKept}, wide equations ${r.images.wideEquations.length}; ` +
        `pre ${r.code.pre}, code ${r.code.code}, long words ${r.code.longWords}; ` +
        `widths ${r.layout.widths}, floats ${r.layout.floats}, columns ${r.layout.columns}, stacked ${r.layout.stacked}; ` +
        `docs changed ${r.documentsChanged}${r.warnings.length ? `; warnings: ${r.warnings.join(" | ")}` : ""}`,
    );
  return 0;
}

process.exitCode = await main(process.argv.slice(2));
