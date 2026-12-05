// Development CLI: node packages/pdf-to-epub/scripts/inspect.mts in.pdf [what] [page]
// Prints what the stages handed on: "blocks" (default, before S17), "headed" (after S14),
// "page" (S6 regions, S8 notes and S10 blocks of one page, 1-based).

import { readFile } from "node:fs/promises";
import { convertPdf, type Inspected } from "../src/index.ts";
import { blockText } from "../src/stages/s18-inlines.ts";
import type { Block } from "../src/types.ts";
import { extractorFromArgs } from "./extractor.mts";

const argv = process.argv.slice(2);
const extractor = await extractorFromArgs(argv);
const [input, what = "blocks", pageArg] = argv;
if (!input) {
  console.error("usage: node scripts/inspect.mts in.pdf [blocks|headed|page] [page]");
  process.exit(1);
}
const seen: Partial<Inspected> = {};
const result = await convertPdf(new Uint8Array(await readFile(input)), {
  extractor,
  inspect: (name: keyof Inspected, value: unknown) => {
    (seen as Record<string, unknown>)[name] = value;
  },
} as Parameters<typeof convertPdf>[1]);

const tag = (b: Block) => {
  const h = b.kind === "heading" ? `${b.level}${b.chapterStart ? "*" : ""}` : "";
  const c = "className" in b && b.className ? `.${b.className}` : "";
  const f = b.kind === "paragraph" && b.flow?.heading ? "?" : "";
  return `[${b.kind}${h}${c}${f} p${b.pageIndex + 1}]`;
};
const show = (b: Block) => `${tag(b)} ${blockText(b).replace(/\s+/g, " ")}`;

if (what === "page") {
  const i = Number(pageArg ?? 1) - 1;
  const layout = seen.layouts?.[i];
  for (const [n, r] of (layout?.regions ?? []).entries())
    console.log(
      `region ${n} ${JSON.stringify(r.box)} ${r.kind ?? ""}\n${r.lines.map((l) => `  ${l.baseline.toFixed(1)} x${l.box.x.toFixed(1)}-${(l.box.x + l.box.width).toFixed(1)} s${l.size.toFixed(1)} ${l.text}`).join("\n")}`,
    );
  const pb = seen.pageBlocks?.[i];
  console.log(`notes: ${pb?.notes.length}`);
  for (const l of pb?.notes ?? []) console.log(`  ${l.text}`);
  for (const b of pb?.blocks ?? []) console.log(show(b));
} else {
  for (const b of (what === "headed" ? seen.headed : seen.blocks) ?? []) console.log(show(b));
}
console.error(JSON.stringify({ gaveUp: result.gaveUp, rules: result.report.rules }));
