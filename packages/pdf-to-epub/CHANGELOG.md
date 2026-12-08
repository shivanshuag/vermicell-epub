# Changelog

## 0.1.0 (unreleased)

- First public release: `convertPdf`, which turns a PDF into a reflowable EPUB 3 through
  stages S1 to S18 (page triage, characters, lines, furniture, reading order, paragraphs,
  joins, hyphenation, headings, footnotes, floats, tables, equations, references, quality
  gate, assembly), or gives up with a reason (`scanned`, `garbled`, `maths` and others) when
  the PDF would read badly as an EPUB.
- A report with each conversion: pages, timings, where each metadata field came from,
  warnings, and the drop ledger of every text left out on purpose.
- `updateEpubMetadata`, which rewrites only the metadata and cover and copies everything else
  byte for byte.
- The `./worker` and `./client` entries (`convertInWorker`) for a module Web Worker, with
  progress and cancelling.
- Optional extractors `./liteparse` and `./edgeparse`; pdf.js stays the default.
- pdf.js data files (CMaps, standard fonts, WebAssembly decoders) ship under `assets/pdfjs/`.
- The `pdf-to-epub` command.
- An accent that TeX raises over a tall letter stays on that letter's line as its combining
  mark, with the letter's scripts after it, instead of splitting the sentence (W-11, W-12).
- A bare page number that is a page's outermost row, a line clear of the text, is taken as a
  page number even where it sits close under the last line on most pages (W-18).
