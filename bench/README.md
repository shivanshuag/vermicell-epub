# bench: the public measuring kit

Every change to the PDF converter is measured here before it is merged: each corpus document is
converted with the working tree, scored against its truth file, checked with no-key checks
(`packages/pdf-to-epub/test/checks`) and with EPUBCheck, and compared with the committed floor
in `pdf/scoreboard.json`. The rule is **0 worse**: no number may get worse.

## Corpus

All of it can be redistributed; build scripts download or typeset it into `bench/.cache/pdf`
(ignored by git). Licences are listed per document in the `corpus.json` files.

| set | what | built by |
| --- | --- | --- |
| books (`pdf/corpus.json`) | four public-domain books typeset with Typst from Project Gutenberg texts (a novel with drop caps and running heads, poems, prose with footnotes, a plain novel), a scan with no text layer, a two-column annotated reprint, a Project Gutenberg PDF, and a CC BY arXiv paper | `pdf/build-corpus.sh` |
| papers (`pdf/papers/corpus.json`) | eight CC BY 4.0 papers in common LaTeX and journal styles, and a synthetic three-column paper | `pdf/papers/fetch.sh` (and `build-corpus.sh` for the three-column one) |
| articles (`articles/pages.json`) | eight openly licensed web pages (Wikipedia, Wikinews, NASA, Creative Commons, MDN, Mozilla Hacks, EFF) saved as HTML, with answer keys in `articles/truth`; licences and attribution in `articles/sources.json` | committed (`articles/pages`) |
| langs (`pdf/langs/corpus.json`) | Chinese, Japanese, Hindi and Arabic PDFs: Typst and Chromium typesetting of public-domain texts, hand-written PDFs with predefined CMaps and legacy fonts, and a real PDF from Wikimedia Commons | `pdf/langs/build-langs.sh` |

Truth files (`pdf/truth`, `pdf/papers/truth`, `pdf/langs/truth`) say what a good EPUB holds:
chapters and levels, sample paragraphs that must come out whole, line-end hyphens and how to
rejoin them, verse lines, footnotes, running heads that must be gone, or that the converter
must give up. The Typst books' truth is generated from the same text the PDF was typeset from
(`pdf/make-truth-typst.py`, which reads the PDF's text layer with `pdf/pdf-text.mjs`).

Requirements: Node 24+, Python 3, curl, Java 17+ for EPUBCheck, and Typst 0.14.2 (downloaded
on Linux x86-64; set `TYPST` elsewhere). The Chromium-made language PDFs need Playwright with
Chromium; without it they are skipped (set `PLAYWRIGHT_PACKAGE_DIR` to a folder whose
`node_modules` has `playwright`).

## Running it

The kit runs the packages from source, so Node needs the `vermicell-source` export condition:

```sh
export NODE_OPTIONS=--conditions=vermicell-source
bash bench/fetch-epubcheck.sh
bash bench/pdf/build-corpus.sh
bash bench/pdf/papers/fetch.sh
bash bench/pdf/langs/build-langs.sh

node bench/articles/run.mts --offline                      # the article EPUBs the board checks
node bench/pdf/scoreboard.mts --convert --quick --jobs 2   # quick tier, while iterating
node bench/pdf/scoreboard.mts --convert --jobs 2           # the full board (the gate)
node bench/pdf/scoreboard.mts --convert --jobs 2 --write   # save improved numbers as the new floor
```

Outputs (EPUBs, reports, scorer results) go to `bench/.work/pdf` (or `BENCH_WORK`). Documents
whose PDF is missing are skipped. A machine with little memory should keep `--jobs` at 1 or 2.

Scorers: `pdf/score.mts` (books), `pdf/papers/score-papers.mts` (papers, also a "forced" run
that converts past the give-ups to score the rebuild itself), `pdf/langs/score-langs.mts`
(languages, with and without CMaps). `articles/score.mts` scores the article EPUBs against their answer keys (title, authors, date,
first and last paragraph, headings, images, code, tables, notes). `pdf/compare.mts` runs the books through each extractor
(pdf.js, and the optional LiteParse and EdgeParse) side by side.

## Character and structure comparisons

The [content fidelity benchmark](fidelity/README.md) compares two saved PDF scoreboard runs
or custom pairs of EPUBs against shared text and optional structure keys. It reports Unicode
edits, whitespace, sequence and coverage changes separately from conversion verdicts.
It leaves the committed scoreboard floor unchanged.
