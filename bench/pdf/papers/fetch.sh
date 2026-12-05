#!/usr/bin/env bash
# Fetches the papers corpus (bench/pdf/papers/corpus.json) into bench/.cache/pdf/papers/:
#   corpus/<id>.pdf     the PDF
#   src/<id>.tar.gz     the arXiv LaTeX source (arXiv papers only), extracted to src/<id>/
# Idempotent: files already present are not fetched again. Polite to arXiv: one request
# every 4 s, through export.arxiv.org. Every paper is CC BY 4.0 (see corpus.json).
#
#   bench/pdf/papers/fetch.sh
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../../.." && pwd)
OUT=$ROOT/bench/.cache/pdf/papers
mkdir -p "$OUT/corpus" "$OUT/src"
UA="pdf-to-epub-papers-corpus/0.1 (pdf-to-epub test corpus)"

get() { # get <url> <file>
  [ -s "$2" ] && return 0
  echo "fetch $1"
  curl -fsSL -m 300 -A "$UA" "$1" -o "$2.part" && mv "$2.part" "$2"
  sleep 4
}

# id                arXiv id with version
ARXIV=(
  "ieee-dprtfl      2505.23813v1"
  "acm-hlsad        2505.24534v1"
  "iclr-knob        2411.07404v4"
  "amsart-gibbs     2412.09790v2"
  "revtex-transport 2505.23906v1"
  "acl-dropout      2505.24788v1"
  "long-swelancer   2502.12115v4"
)
for row in "${ARXIV[@]}"; do
  read -r id ax <<<"$row"
  get "https://export.arxiv.org/pdf/$ax" "$OUT/corpus/$id.pdf"
  get "https://export.arxiv.org/e-print/$ax" "$OUT/src/$id.tar.gz"
  if [ ! -d "$OUT/src/$id" ]; then
    mkdir -p "$OUT/src/$id"
    if tar -tzf "$OUT/src/$id.tar.gz" >/dev/null 2>&1; then
      tar -xzf "$OUT/src/$id.tar.gz" -C "$OUT/src/$id" --no-same-owner
    else
      gunzip -c "$OUT/src/$id.tar.gz" >"$OUT/src/$id/main.tex"
    fi
  fi
done

# PLOS ONE (CC BY 4.0), the publisher's printable PDF; also indexed in PubMed Central (PMC11146739).
get "https://journals.plos.org/plosone/article/file?id=10.1371/journal.pone.0304464&type=printable" \
  "$OUT/corpus/plos-llcl.pdf"

for f in "$OUT"/corpus/*.pdf; do
  head -c 5 "$f" | grep -q '%PDF-' || { echo "not a PDF: $f" >&2; exit 1; }
done
echo "ok: $(ls "$OUT"/corpus/*.pdf | wc -l) PDFs in $OUT/corpus"
