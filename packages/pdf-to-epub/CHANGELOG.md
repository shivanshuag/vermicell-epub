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
