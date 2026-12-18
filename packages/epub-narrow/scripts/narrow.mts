// Narrows EPUB files from the command line.
//
//   node packages/epub-narrow/scripts/narrow.mts in.epub out.epub [--size palma|move] [--json]

import { readFile, writeFile } from "node:fs/promises";
import { MOVE, narrowEpub, PALMA } from "../src/index.ts";

const args = process.argv.slice(2);
const flag = (f: string) => args.includes(f);
const value = (f: string) => (flag(f) ? args[args.indexOf(f) + 1] : undefined);
const [input, output] = args.filter(
  (a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--size"),
);
if (!input || !output) {
  console.error("usage: narrow.mts in.epub out.epub [--size palma|move] [--json]");
  process.exit(1);
}
const screen = value("--size") === "move" ? MOVE : PALMA;
const { epub, report } = narrowEpub(new Uint8Array(await readFile(input)), { screen });
await writeFile(output, epub);
if (flag("--json")) console.log(JSON.stringify(report, null, 1));
else {
  const r = report;
  console.log(
    `${input}: tables kept ${r.tables.kept}, as rows ${r.tables.rows}, unwrapped ${r.tables.unwrapped}; ` +
      `figures turned ${r.images.turned}, widened ${r.images.widened}, small kept ${r.images.smallKept}, wide equations ${r.images.wideEquations.length}, line art shrunk ${r.images.shrunk}; ` +
      `pre ${r.code.pre}, code ${r.code.code}, long words ${r.code.longWords}; ` +
      `widths ${r.layout.widths}, floats ${r.layout.floats}, columns ${r.layout.columns}, stacked ${r.layout.stacked}; ` +
      `docs changed ${r.documentsChanged}${r.warnings.length ? `; warnings: ${r.warnings.join(" | ")}` : ""}`,
  );
}
