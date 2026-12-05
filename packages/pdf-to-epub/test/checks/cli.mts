// The no-key checks from the command line.
//
//   node packages/pdf-to-epub/test/checks/cli.mts book.epub [--pdf book.pdf] [--json] [--all]
//   node packages/pdf-to-epub/test/checks/cli.mts --convert book.pdf [--json] [--all]
//
// With an EPUB alone (ours or html-to-epub's) only the EPUB-side checks run. --pdf adds text
// conservation, centring and bookmarks; --convert converts the PDF first and adds the bleed
// check. Prints counts per check and the first findings of each (--all: every finding).
// Exits 1 when any check has findings.

import { readFile } from "node:fs/promises";
import { tally } from "./checks.ts";
import { checkEpub, convertAndCheck, type Findings } from "./run.ts";

const args = process.argv.slice(2);
const flag = (f: string) => args.includes(f);
const value = (f: string) => (flag(f) ? args[args.indexOf(f) + 1] : undefined);
const json = flag("--json");
const all = flag("--all");

let findings: Findings | undefined;
const conv = value("--convert");
if (conv) {
  const r = await convertAndCheck(new Uint8Array(await readFile(conv)));
  if (!r.findings) {
    console.error(`gave up: ${r.result.gaveUp?.code}`);
    process.exit(2);
  }
  findings = r.findings;
} else {
  const epub = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--pdf");
  if (!epub) {
    console.error("usage: cli.mts book.epub [--pdf book.pdf] | --convert book.pdf");
    process.exit(1);
  }
  const pdf = value("--pdf");
  findings = await checkEpub(
    new Uint8Array(await readFile(epub)),
    pdf ? new Uint8Array(await readFile(pdf)) : undefined,
  );
}

if (json) console.log(JSON.stringify({ counts: tally(findings), findings }, null, 1));
else {
  const counts = tally(findings);
  for (const [k, list] of Object.entries(findings)) {
    console.log(`${k.padEnd(18)} ${counts[k as keyof typeof counts]}`);
    for (const f of all ? list : list.slice(0, 5))
      console.log(`    ${f.where}  ${f.detail}${f.count && f.count > 1 ? ` ×${f.count}` : ""}`);
  }
}
process.exit(Object.values(tally(findings)).some((n) => n) ? 1 : 0);
