#!/usr/bin/env bash
# Rebuilds the book corpus of the PDF scoreboard into bench/.cache/pdf/corpus/ (ignored by
# git). Idempotent: downloads are skipped when the file is already there with the expected
# SHA-256, and the Typst books are recompiled reproducibly (fixed SOURCE_DATE_EPOCH, Typst's
# embedded fonts only).
#
#   bash bench/pdf/build-corpus.sh
#
#   TYPST=/path/to/typst   use this Typst 0.14.2 binary instead of downloading the Linux x86-64
#                          release (needed on other platforms; the PDFs depend on the version)
#
# Sources (see corpus.json for licences): Project Gutenberg texts (via its pglaf mirror when
# gutenberg.org is down), one Project Gutenberg PDF, one CC BY 4.0 arXiv paper, and the Typst
# release binary (Apache-2.0). pp-two-column.pdf is committed (corpus-src/make-b.py made it).
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/../.." && pwd)
SRC=$ROOT/bench/pdf/corpus-src
CACHE=$ROOT/bench/.cache/pdf
DL=$CACHE/dl
OUT=$CACHE/corpus
BIN=$CACHE/bin
UA="pdf-to-epub-test-corpus (one-off download)"
mkdir -p "$DL/txt" "$OUT" "$BIN" "$CACHE/build"

sha_ok() { [ -f "$1" ] && echo "$2  $1" | sha256sum -c --status; }

# fetch <dest> <sha256> <url> [fallback-url...]
fetch() {
  local dest=$1 sha=$2; shift 2
  if sha_ok "$dest" "$sha"; then return; fi
  for url in "$@"; do
    echo "fetch $url"
    if curl -fsSL -m 300 -A "$UA" -o "$dest.part" "$url" && echo "$sha  $dest.part" | sha256sum -c --status; then
      mv "$dest.part" "$dest"; sleep 2; return
    fi
    echo "  failed or checksum mismatch"; rm -f "$dest.part"; sleep 2
  done
  echo "could not fetch $dest" >&2; exit 1
}

# Project Gutenberg path on its mirrors: 37157 -> 3/7/1/5/37157, 11 -> 1/11.
pg_dir() { local n=$1; if [ ${#n} -le 2 ]; then echo "${n:0:1}/$n"; else echo "$(echo "${n%?}" | sed 's/./&\//g')$n"; fi; }
pg() { # pg <number> <file> <dest> <sha>
  fetch "$3" "$4" "https://www.gutenberg.org/files/$1/$2" "https://aleph.pglaf.org/$(pg_dir "$1")/$2"
}

# ---- Typst 0.14.2 (official static binary, Apache-2.0) ----
TYPST_VER=v0.14.2
TYPST_SHA=a6044cbad2a954deb921167e257e120ac0a16b20339ec01121194ff9d394996d
if [ -n "${TYPST:-}" ]; then
  T=$TYPST
else
  T=$BIN/typst
  if ! "$T" --version 2>/dev/null | grep -q "${TYPST_VER#v}"; then
    if [ "$(uname -s)-$(uname -m)" != "Linux-x86_64" ]; then
      echo "set TYPST to a Typst ${TYPST_VER#v} binary (only the Linux x86-64 one is downloaded)" >&2; exit 1
    fi
    mkdir -p "$DL/typst"
    fetch "$DL/typst/typst.tar.xz" "$TYPST_SHA" \
      "https://github.com/typst/typst/releases/download/$TYPST_VER/typst-x86_64-unknown-linux-musl.tar.xz"
    tar -xJf "$DL/typst/typst.tar.xz" -C "$DL/typst"
    cp "$DL/typst/typst-x86_64-unknown-linux-musl/typst" "$T"
  fi
fi
"$T" --version | grep -q "${TYPST_VER#v}" || echo "warning: $("$T" --version) is not Typst ${TYPST_VER#v}; the PDFs may differ" >&2

# ---- Real PDFs ----
pg 37157 37157-pdf.pdf "$DL/pg37157.pdf" 8fe431c5fe74282a246258786cedb7b143108cf76b72aa177d87a023f9999897
fetch "$DL/arxiv-2611.10561v1.pdf" 346bbbabb66dd2085f33416ca3ec2b817332b6f2b342420d8272c1a30dc4d024 \
  "https://arxiv.org/pdf/2611.10561v1"
cp -f "$DL/pg37157.pdf" "$OUT/poincare.pdf"
cp -f "$DL/arxiv-2611.10561v1.pdf" "$OUT/arxiv-bambidrop.pdf"

# ---- The two-column reprint (committed; made by corpus-src/make-b.py and Ghostscript) ----
cp -f "$SRC/pp-two-column.pdf" "$OUT/pp-two-column.pdf"

# ---- Typst books from Project Gutenberg texts ----
pg 11 11-0.txt "$DL/txt/pg11.txt" a3a27f8edbf7fcd9b8ba8435494440e24952deaa3e2f2d65192d4cb7ca403754
pg 12242 12242-0.txt "$DL/txt/pg12242.txt" c3af83011e494155b576cf0ecbb675d2db15b68efa273ba3769c8bd0aaf191e7
pg 9662 9662-8.txt "$DL/txt/pg9662.txt" 7851131df4e8ed0a362f9436537a856aa416d6ac630975b16b20e64656089d43
pg 84 84-0.txt "$DL/txt/pg84.txt" 06c37d2c52d208d3d81eb12c3b10b5edbd7728b73554325ddceadbe2fb427e77

typeset() { # typeset <book> <pg-number> [<corpus id>, default the book]
  local b=$CACHE/build/$1 id=${3:-$1}
  mkdir -p "$b"
  python3 -I "$SRC/gen-body.py" "$1" "$DL/txt/pg$2.txt" "$b/body.json"
  cp -f "$SRC/lib.typ" "$SRC/$1.typ" "$b/"
  SOURCE_DATE_EPOCH=1767225600 "$T" compile --ignore-system-fonts --root "$b" "$b/$1.typ" "$OUT/$id.pdf"
}
typeset alice 11
typeset dickinson 12242
typeset hume 9662
typeset frankenstein 84 frankenstein-typst

# ---- The scan: pages 3-12 of frankenstein-typst as images only, no text layer ----
b=$CACHE/build/scanned
mkdir -p "$b"
rm -f "$b"/p*.png
"$T" compile --ignore-system-fonts --root "$CACHE/build/frankenstein" --format png --ppi 150 \
  --pages 3-12 "$CACHE/build/frankenstein/frankenstein.typ" "$b/p{0p}.png"
cp -f "$SRC/scanned.typ" "$b/"
SOURCE_DATE_EPOCH=1767225600 "$T" compile --ignore-system-fonts --root "$b" "$b/scanned.typ" "$OUT/scanned.pdf"

# The synthetic three-column paper of the papers corpus (bench/pdf/papers/typst/): Hume's prose
# (from the hume build above) in a three-column Typst layout.
b=$CACHE/build/tricol-tidepools
mkdir -p "$b" "$CACHE/papers/corpus"
python3 -I "$ROOT/bench/pdf/papers/typst/gen-tricol.py" "$b/body.json" "$CACHE/build/hume/body.json"
cp -f "$SRC/lib.typ" "$ROOT/bench/pdf/papers/typst/tricol.typ" "$b/"
SOURCE_DATE_EPOCH=1767225600 "$T" compile --ignore-system-fonts --root "$b" "$b/tricol.typ" "$CACHE/papers/corpus/tricol-tidepools.pdf"

echo "corpus ready in $OUT:"
ls -l "$OUT"
