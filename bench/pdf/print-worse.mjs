// Prints the check findings behind every number the quick scoreboard counted as worse, so a red
// CI run shows which text went missing and not only how many.
//   node bench/pdf/print-worse.mjs <scoreboard --json output>
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const [runJson] = process.argv.slice(2);
if (!runJson || !existsSync(runJson)) {
  console.log(`print-worse: no scoreboard output at ${runJson}`);
  process.exit(0);
}
const { worse } = JSON.parse(readFileSync(runJson, "utf8"));
const dir = join(import.meta.dirname, "../.work/pdf/checks");
const rows = existsSync(dir)
  ? readdirSync(dir)
      .filter((f) => f.endsWith(".json"))
      .flatMap((f) => JSON.parse(readFileSync(join(dir, f), "utf8")).rows ?? [])
  : [];
for (const c of worse ?? []) {
  const m = /^check (.+)$/.exec(c.what);
  if (!m) continue;
  const [, id, conv] = c.doc.split("/");
  const row = rows.find((r) => r.id === id && (!conv || r.conv === conv) && r.findings);
  const list = row?.findings?.[m[1]] ?? [];
  console.log(`\n${c.doc}  ${m[1]}  ${c.was} → ${c.now}`);
  for (const f of list) console.log(`  ${f.where}: ${f.detail}${f.count ? ` (${f.count})` : ""}`);
}
