#!/usr/bin/env bash
# Builds the language corpus (bench/pdf/langs/corpus.json) into bench/.cache/pdf/langs/corpus/.
# Idempotent: downloads are skipped when the file is already there (and checked against the
# recorded sha256 when one is known), PDFs are rebuilt from the downloads.
#
#   bash bench/pdf/langs/build-langs.sh
#
# Downloads (all public domain or OFL, see corpus.json): Noto fonts from github.com/notofonts,
# Wikisource pages through the MediaWiki parse API (one request every 6 s, maxlag=5 — Wikisource
# answers 429 to faster clients), one Aozora Bunko page, three ws-export EPUBs and one Commons PDF.
set -euo pipefail
R=$(cd "$(dirname "$0")/../../.." && pwd)
L=$R/bench/pdf/langs
C=$R/bench/.cache/pdf/langs
DL=$C/dl
TYPST=$R/bench/.cache/pdf/bin/typst
UA="pdf-to-epub-test-corpus (one-off download)"
mkdir -p "$DL"/{fonts,wiki,aozora,real} "$C"/{build,corpus}

sha_ok() { [ -z "$2" ] || [ "$(sha256sum "$1" | cut -d' ' -f1)" = "$2" ] || { echo "sha256 mismatch: $1" >&2; return 1; }; }
fetch() { # fetch <dest> <sha256|""> <url> [sleep]
  if [ -s "$1" ]; then sha_ok "$1" "$2"; return; fi
  echo "fetch $3" >&2
  curl -fsSL -A "$UA" --retry 3 --retry-delay 20 -o "$1.part" "$3"
  mv "$1.part" "$1"
  sha_ok "$1" "$2"
  sleep "${4:-1}"
}

# ---- fonts (SIL OFL 1.1)
NF=https://github.com/notofonts/notofonts.github.io/raw/main/fonts
CJK=https://github.com/notofonts/noto-cjk/raw/main/Serif/SubsetOTF
fetch "$DL/fonts/NotoSerifDevanagari-Regular.ttf" e272d11d271c61a8d5d0f65764fd368ae53b9f9dabcce244a8941aa8f32ccc70 $NF/NotoSerifDevanagari/hinted/ttf/NotoSerifDevanagari-Regular.ttf
fetch "$DL/fonts/NotoSerifDevanagari-Bold.ttf" 0544878a7b09ea1dc16d9de1f7a1f8cf82beb255d66a287712bb05a24336bcc0 $NF/NotoSerifDevanagari/hinted/ttf/NotoSerifDevanagari-Bold.ttf
fetch "$DL/fonts/NotoNaskhArabic-Regular.ttf" 6f0a92031367b2f5a2078fe9d24f3433122b61a0bad57c423aad8f3c39aa2e6e $NF/NotoNaskhArabic/hinted/ttf/NotoNaskhArabic-Regular.ttf
fetch "$DL/fonts/NotoNaskhArabic-Bold.ttf" 04017b0ccdd1156dcde3bc386734c1b03165261762f16a025c8afc9088ae76e9 $NF/NotoNaskhArabic/hinted/ttf/NotoNaskhArabic-Bold.ttf
fetch "$DL/fonts/NotoSerifSC-Regular.otf" e8f396decc1f0963a016a989c3d8852e863d1350996f573860a80767c83a1cd3 $CJK/SC/NotoSerifSC-Regular.otf
fetch "$DL/fonts/NotoSerifSC-Bold.otf" 24693d48bdb9152f0a06b02af625638a1097abd6de4010ebba027f6e82710527 $CJK/SC/NotoSerifSC-Bold.otf
fetch "$DL/fonts/NotoSerifJP-Regular.otf" 2c9a12dbd4f2408c4610c7ee84a108b62d7236c3775baed618c64d9cb44b2f04 $CJK/JP/NotoSerifJP-Regular.otf
fetch "$DL/fonts/LICENSE-noto-cjk.txt" "" https://github.com/notofonts/noto-cjk/raw/main/Serif/LICENSE
fetch "$DL/fonts/OFL-notofonts.txt" "" https://github.com/notofonts/devanagari/raw/main/OFL.txt

# ---- Wikisource (public domain texts), pinned to the revisions used
wiki() { # wiki <dest> <lang> <variant|""> <revid>
  local v=""; [ -n "$3" ] && v="&variant=$3"
  fetch "$DL/wiki/$1" "" "https://$2.wikisource.org/w/api.php?action=parse&oldid=$4&prop=text%7Crevid%7Cdisplaytitle&format=json&formatversion=2&maxlag=5$v" 6
}
wiki zh-1.json zh zh-hans 2605391   # 狂人日記
wiki zh-2.json zh zh-hans 2605389   # 孔乙己
wiki zh-3.json zh zh-hans 2523886   # 藥
wiki zh-4.json zh zh-hans 2570945   # 故鄉
wiki zh-5.json zh zh-hans 10675925  # 一件小事
wiki hi-1.json hi "" 516634         # सप्तसरोज/बड़े घर की बेटी
wiki hi-2.json hi "" 516646         # सप्तसरोज/नमक का दारोगा
wiki hi-4.json hi "" 600334         # मानसरोवर १/पूस की रात
wiki ar-2.json ar "" 143826         # الأجنحة المتكسرة/الكآبة الخرساء
wiki ar-3.json ar "" 143818         # الأجنحة المتكسرة/يد القضاء
wiki ar-4.json ar "" 195073         # الأجنحة المتكسرة/في باب الهيكل
wiki ar-5.json ar "" 143820         # الأجنحة المتكسرة/الشعلة البيضاء

# ---- Aozora Bunko 夢十夜 (public domain)
fetch "$DL/aozora/799_14972.html" d92a8aa62607a8269324f95a7ba8fe6ff71cd56de25b42af566679832109ff04 https://www.aozora.gr.jp/cards/000148/files/799_14972.html

# ---- ws-export EPUBs of three Lu Xun stories (zh Wikisource, public domain); these change when
# the pages are edited, so no sha256 is enforced.
WS="https://ws-export.wmcloud.org/?lang=zh&format=epub-3&page="
fetch "$DL/real/ws-zh-kongyiji.epub" "" "${WS}%E5%AD%94%E4%B9%99%E5%B7%B1" 6
fetch "$DL/real/ws-zh-guxiang.epub" "" "${WS}%E6%95%85%E9%84%89" 6
fetch "$DL/real/ws-zh-yijian.epub" "" "${WS}%E4%B8%80%E4%BB%B6%E5%B0%8F%E4%BA%8B" 6

# ---- Wikimedia Commons: Godan (Premchand, 1936), a Word 2010 / iText PDF
fetch "$DL/real/commons-godan.pdf" c63b63e3fcab79cf1614fd285703b12a0fb3c6950b6d57f7b7005ec99c8930e3 https://upload.wikimedia.org/wikipedia/commons/7/73/Godan_-_Premchand_-_Hindi_Novel.pdf

# ---- texts -> body.json
python3 -I "$L/gen-texts.py" "$DL" "$C/build"

# ---- Typst books (hi and ar from Typst are kept as hi-typst / ar-typst: broken ToUnicode)
for id in zh-typeset hi-typeset ar-typeset; do
  out=${id/-typeset/-typst}; [ "$id" = zh-typeset ] && out=zh-typeset
  cp "$L/typst/book.typ" "$L/typst/$id.typ" "$C/build/$id/"
  SOURCE_DATE_EPOCH=1767225600 "$TYPST" compile --ignore-system-fonts --font-path "$DL/fonts" \
    --root "$C/build/$id" "$C/build/$id/$id.typ" "$C/corpus/$out.pdf"
done

# ---- Chromium-made PDFs (Playwright with Chromium, found from PLAYWRIGHT_PACKAGE_DIR or the
# current folder; skipped when it is not installed)
if node -e 'require(require("node:module").createRequire((process.env.PLAYWRIGHT_PACKAGE_DIR || process.cwd()) + "/package.json").resolve("playwright"))' 2>/dev/null; then
node "$L/make-ja-vertical.mjs" "$C/build/ja-vertical/body.json" "$DL/fonts/NotoSerifJP-Regular.otf" "$C/corpus/ja-vertical.pdf"
node "$L/make-chromium-book.mjs" "$C/build/hi-typeset/body.json" "$C/corpus/hi-typeset.pdf" hi ltr devanagari-first \
  "$DL/fonts/NotoSerifDevanagari-Regular.ttf" "$DL/fonts/NotoSerifDevanagari-Bold.ttf"
node "$L/make-chromium-book.mjs" "$C/build/ar-typeset/body.json" "$C/corpus/ar-typeset.pdf" ar rtl arabic-indic \
  "$DL/fonts/NotoNaskhArabic-Regular.ttf" "$DL/fonts/NotoNaskhArabic-Bold.ttf"
node "$L/make-ws-print.mjs" "$C/corpus/zh-wikisource.pdf" "$DL/fonts/NotoSerifSC-Regular.otf" \
  "$DL/real/ws-zh-kongyiji.epub" "$DL/real/ws-zh-guxiang.epub" "$DL/real/ws-zh-yijian.epub"
else
  echo "Playwright not found: skipping ja-vertical, hi-typeset, ar-typeset and zh-wikisource" >&2
fi

# ---- hand-written PDFs (Adobe-GB1 predefined CMap; legacy Kruti-Dev-style font)
python3 -I "$L/make-handmade-pdfs.py" "$C/build" "$DL/fonts" "$C/corpus"

# ---- the real PDF as is
cp -f "$DL/real/commons-godan.pdf" "$C/corpus/hi-godan.pdf"

# ---- truth files
python3 -I "$L/make-truth-langs.py" "$C/build" "$C/corpus" "$L/truth"
ls -l "$C/corpus"
