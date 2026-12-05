#!/usr/bin/env bash
# Downloads EPUBCheck 5.4.0 (W3C, BSD-3-Clause; needs Java 17 or later) into
# bench/.cache/epubcheck/epubcheck-5.4.0/epubcheck.jar, where the tests and the scoreboard
# look for it. Skipped when it is already there.
#
#   bash bench/fetch-epubcheck.sh
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
DIR=$ROOT/bench/.cache/epubcheck
VER=5.4.0
SHA=33350c61038e71dfb3d45a76aed04bf5481e6d5500cb780f6e98db8bbd15a28c
URL=https://github.com/w3c/epubcheck/releases/download/v$VER/epubcheck-$VER.zip

if [ -f "$DIR/epubcheck-$VER/epubcheck.jar" ]; then
  echo "EPUBCheck $VER is in $DIR"
  exit 0
fi
mkdir -p "$DIR"
if ! { [ -f "$DIR/epubcheck-$VER.zip" ] && echo "$SHA  $DIR/epubcheck-$VER.zip" | sha256sum -c --status; }; then
  echo "fetch $URL"
  curl -fsSL -m 600 -o "$DIR/epubcheck-$VER.zip.part" "$URL"
  echo "$SHA  $DIR/epubcheck-$VER.zip.part" | sha256sum -c --status || {
    echo "checksum mismatch for $URL" >&2
    exit 1
  }
  mv "$DIR/epubcheck-$VER.zip.part" "$DIR/epubcheck-$VER.zip"
fi
(cd "$DIR" && unzip -q -o "epubcheck-$VER.zip")
java -version 2>&1 | head -1 || echo "warning: java not found; EPUBCheck needs Java 17 or later" >&2
echo "EPUBCheck $VER is in $DIR"
