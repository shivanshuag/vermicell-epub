# pdf-to-epub

Turns a PDF into a reflowable EPUB 3. It runs in a browser Web Worker or in Node, with no
server and no native code. When a PDF would read badly as an EPUB (a scan, garbled fonts,
heavy maths), it says so and gives no book, so the caller can keep the PDF instead.
Typed screenplays are laid out as scripts (scene headings, cues, dialogue), not as code.

**Status: experimental** (0.1). Every stage is built: S1 to S18 (page triage through EPUB
assembly), with the S19 drop ledger and report. `docs/limits.md` lists what is known to go
wrong, and the API may change before 1.0.

## API

```ts
import { convertPdf, updateEpubMetadata } from "@vermicell/pdf-to-epub";

const result = await convertPdf(pdfBytes, {
  metadata: { title: "Frankenstein", authors: [{ name: "Mary Shelley" }], series: { name: "Classics", index: 2 } },
  onProgress: (e) => console.log(e),
  signal: controller.signal, // aborting rejects with the abort reason
});
if (result.gaveUp) {
  // { code: "scanned" | "garbled" | "maths" | …, message, rule? }; keep the PDF.
} else {
  save(result.epub); // Uint8Array
}
console.log(result.report); // pages, sources, timings, metadata sources, warnings

// Change metadata later without converting again (null removes a field):
const renamed = updateEpubMetadata(result.epub, { title: "New title", cover: jpegBytes, series: null });
```

`convertPdf` never throws for a bad PDF: anything that goes wrong becomes a give-up. It rejects
only when `signal` aborts. The same bytes and options always give the same EPUB bytes.

### In a Web Worker

Make a worker file of your own that imports the package's `./worker` entry (it serves
conversion requests on import), and talk to it from the page through the `./client` entry:

```ts
// convert.worker.ts
import "@vermicell/pdf-to-epub/worker";
```

```ts
// main thread
import { convertInWorker } from "@vermicell/pdf-to-epub/client";

const worker = new Worker(new URL("./convert.worker.ts", import.meta.url), { type: "module" });
const result = await convertInWorker(worker, pdfBytes, { onProgress, signal });
```

Bundlers such as Vite resolve `new URL(…, import.meta.url)` only for a relative path, not a
package name, which is why the worker is a file of your own. With Vite, set
`worker: { format: "es" }`.

The PDF goes to the worker as a transferred `ArrayBuffer` (so `pdfBytes` is empty afterwards;
pass a copy to keep it), and the EPUB comes back the same way. Aborting `signal` cancels the
conversion in the worker.

### pdf.js

The default extractor is pdf.js (`pdfjs-dist`, legacy build). Its parser runs in the calling
thread, which is already a worker in the browser, so no second worker is started. Pass
`pdfjs: { standardFontDataUrl, cMapUrl }` (or `pdfjsExtractor({...})` as `extractor`) so pdf.js
can find its font metrics and CMaps; in Node these are directories inside `pdfjs-dist`.

Other extractors can be plugged in through the `Extractor` interface in `src/types.ts`. They
may supply raw text items, pre-built lines, or blocks (rules §1.3).

### Equations as MathML (opt-in)

By default a display equation is a picture of the page with its number kept as text. With
`mathml: true` (CLI `--mathml`; `convertInWorker(worker, bytes, { mathml: true })`), equations
are read from the PDF's own glyphs and rules (each glyph's box, font and TeX glyph name, the
fraction bars and radical tops) and written as MathML where the reading is sure; the others keep
their pictures (W-1611).

```ts
const result = await convertPdf(pdfBytes, { mathml: true });
// result.report.rules["W-1611"]: equations written as MathML
```

With your own pdf.js extractor, pass `pdfjsExtractor({ mathGlyphs: true })` too; other extractors
give no glyph boxes, so every equation keeps its picture.

Measured on TeX papers whose LaTeX is known: one paper's 175 display equations all written and
right; 304 equations of 14 other papers typeset again from their LaTeX, 292 right and 12 kept as
pictures in Computer Modern, 287 right, 15 pictures and 2 wrong in Times. About 2 ms an equation.

It is off by default because readers differ. From a desk check, not yet confirmed on devices:
Apple Books, KOReader, Thorium, calibre, Kindle (through Send to Kindle) and Kobo kepubs render
MathML; plain Kobo EPUBs, PocketBook and some e-ink readers show it as run-together text, and no
reader was found that shows the `altimg` picture instead. Turn it on only for readers that render
MathML.

Known limits:
- Only TeX-made PDFs (Computer Modern, Times) were tested. Word's equation editor, MathType and
  other fonts may be read with a wrong structure the self-check cannot see.
- An equation drawn turned, or in a Type 3 or vertical font, keeps its picture; so does one whose
  float box cuts a glyph off, or whose fraction bars are thicker than 1.5 pt (a magnified PDF).
- The reader's tolerances are inline multiples of the glyph size, not yet named limits.

### Optional extractors: LiteParse and EdgeParse

Two WebAssembly text engines are available as separate entry points. Neither is a dependency:
install the engine yourself, then import its entry point. Both hand over raw text items, so
every stage from S1 on is the same as with pdf.js. pdf.js, with its own text reading switched
off, still supplies the outline, metadata, page labels, page sizes, links and images.

```ts
import { liteparseExtractor } from "@vermicell/pdf-to-epub/liteparse"; // @llamaindex/liteparse-wasm
import { edgeparseExtractor } from "@vermicell/pdf-to-epub/edgeparse"; // edgeparse-wasm

await convertPdf(bytes, { extractor: liteparseExtractor({ pdfjs }) });
```

In Node the `.wasm` file is read from the installed package. In a browser the engine fetches
it from beside its own module, or you can pass `wasm` (bytes, a module or a URL).

- **LiteParse** (PDFium) can also run without pdf.js, with `document: "self"`. In that mode
  there is no outline and no title or author. It changes curly quotes and dashes to ASCII, and
  it merges a superscript note marker into the next word.
- **Licence caveat:** LiteParse's wasm has resvg/usvg 0.44 (MPL-2.0) compiled into it. That
  fails this package's licence bar, so `scripts/check-licences.mts` lists the package as
  bundled and rejects it as a production dependency. It is installed here for development
  and comparison only.
- **EdgeParse** (Apache-2.0, written in Rust) gives no page sizes, so it always needs pdf.js. It does not
  apply ToUnicode maps for some CID fonts, which makes the text garbled and the converter
  gives up. It also gets word widths wrong for fonts that have no width table.

## Development

```sh
node packages/pdf-to-epub/scripts/convert.mts in.pdf out.epub   # prints the report
#   add --extractor liteparse|liteparse-alone|edgeparse to try an optional engine
node packages/pdf-to-epub/scripts/check-licences.mts             # dependency licences
pnpm vitest run --project pdf-to-epub
```

Tests run [EPUBCheck](https://github.com/w3c/epubcheck) 5.4 when it is unpacked at
`bench/.cache/epubcheck/epubcheck-5.4.0/epubcheck.jar` (it needs Java), and convert the test
corpus PDFs in `bench/.cache/pdf/corpus` (built by `bench/pdf/build-corpus.sh`) when they are
present; both are skipped otherwise.

### Layout

- `src/types.ts`: the data model for every stage, and the public types.
- `src/extract/`: extractors (pdf.js; optional LiteParse and EdgeParse).
- `src/stages/`: one file per stage (`s1-page-triage.ts`, …) plus fonts and metadata.
- `src/script/`: per-script profiles (W-143: one file per script, `registry.ts` with the calls
  the stages make: `normaliseText`, `dominantProfile`, `blockMarkup`, `scriptOfLanguage`), and
  pdf.js's bidi on glyph units for right-to-left ligatures (`bidi.ts`, `glyph-units.ts`, W-142).
- `src/epub/`: the EPUB 3 writer, `updateEpubMetadata`, and a small ZIP reader and writer.
- `src/index.ts`, `src/worker.ts`, `src/client.ts`: the API and the worker protocol.
- `docs/rules.md`: the rules this converter implements, each with a `W-` number that code,
  tests and the report cite.
- `docs/limits.md`: known limits and what was measured.

## Clean room

This package is written only from `docs/rules.md` and its own tests. No code from other PDF
converters was read or used while writing it, and none should be. Keep it that way: implement
from the rules, and change the rules first when behaviour needs to change.

Every production dependency must be MIT, Apache-2.0, BSD or ISC licensed;
`scripts/check-licences.mts` enforces this and runs as a test.

## Licence

Apache-2.0 (see `LICENSE`). Third-party files it ships, with their own licences, are listed
in `NOTICE`.
