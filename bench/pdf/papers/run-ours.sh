#!/usr/bin/env bash
# Our converter (packages/pdf-to-epub, default pdf.js extractor) on every paper.
#   bench/pdf/papers/run-ours.sh [--forced] [id...]
# Output (BENCH_WORK, default this checkout's bench/.work/pdf): papers/ours/<id>.epub + <id>.report.json (+ <id>.log).
# --forced writes to ours-forced/ instead, running past the maths and quality-gate give-ups
# (see force-hooks.mjs) so the rebuild itself can be scored.
set -uo pipefail
ROOT=$(cd "$(dirname "$0")/../../.." && pwd)
dir=ours; pre=()
if [ "${1:-}" = --forced ]; then dir=ours-forced; pre=(--import "$ROOT/bench/pdf/papers/force-register.mjs"); shift; fi
OUT=${BENCH_WORK:-$ROOT/bench/.work/pdf}/papers/$dir
mkdir -p "$OUT"
ids=("$@")
[ ${#ids[@]} -gt 0 ] || mapfile -t ids < <(node -e 'for (const p of require(process.argv[1]).papers) console.log(p.id)' "$ROOT/bench/pdf/papers/corpus.json")
for id in "${ids[@]}"; do
  rm -f "$OUT/$id.epub"
  node "${pre[@]}" "$ROOT/packages/pdf-to-epub/scripts/convert.mts" "$ROOT/bench/.cache/pdf/papers/corpus/$id.pdf" \
    "$OUT/$id.epub" "$OUT/$id.report.json" >/dev/null 2>"$OUT/$id.log"
  echo "$dir $id exit $? $(grep -v Warning "$OUT/$id.log" | tail -1 | cut -c1-150)"
done
