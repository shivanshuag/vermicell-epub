// Development CLI: node packages/pdf-to-epub/scripts/lines.mts in.pdf page
// Prints one page's lines (1-based page) as S5 left them, furniture marked.

import { readFile } from "node:fs/promises";
import { convertPdf, type Inspected } from "../src/index.ts";

const [input, pageArg = "1"] = process.argv.slice(2);
if (!input) throw new Error("usage: node scripts/lines.mts in.pdf page");
const seen: Partial<Inspected> = {};
await convertPdf(new Uint8Array(await readFile(input)), {
  inspect: (name: keyof Inspected, value: unknown) => {
    (seen as Record<string, unknown>)[name] = value;
  },
} as Parameters<typeof convertPdf>[1]);
const page = seen.pages?.find((p) => p.index === Number(pageArg) - 1);
for (const l of page?.lines ?? [])
  console.log(
    `${l.baseline.toFixed(1)} x${l.box.x.toFixed(1)} s${l.size.toFixed(1)} ${l.furniture ? `[${l.furniture}] ` : ""}${l.text}`,
  );
