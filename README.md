# Vermicell EPUB converters

These packages turn PDFs and web articles into reflowable EPUB 3 books for e-readers. They run
in the browser (in a Web Worker) or in Node, with no server and no native code, and they can
rewrite an EPUB for narrow, tall screens.

| package | what it does |
| --- | --- |
| [`@vermicell/pdf-to-epub`](packages/pdf-to-epub) | a PDF to a reflowable EPUB 3: running heads and page numbers removed, columns, paragraphs, hyphenation, headings, footnotes, verse, tables and figures rebuilt |
| [`@vermicell/html-to-epub`](packages/html-to-epub) | a saved web page (HTML and its URL) to a clean EPUB 3 of the article, with its images, metadata and footnotes |
| [`@vermicell/epub-narrow`](packages/epub-narrow) | rewrites an EPUB for a narrow screen (about 30-40 characters a line): wide tables, wide figures, code and long words |

They are developed for [Vermicell](https://vermicell.com), an online library for e-readers
that is being built, and are free to use in any project.

**Status:** version 0.1, experimental. The API may change between minor versions until 1.0.

## Install

Node 24 or later.

```sh
npm install @vermicell/pdf-to-epub      # PDF to EPUB
npm install @vermicell/html-to-epub     # web article to EPUB
npm install @vermicell/epub-narrow      # narrow-screen rewriting
```

## Command line

```sh
npx @vermicell/pdf-to-epub book.pdf book.epub [report.json]
npx @vermicell/html-to-epub https://example.org/some/article --out article.epub
npx @vermicell/html-to-epub saved-page.html --url https://example.org/some/article --out article.epub
npx @vermicell/epub-narrow book.epub book.narrow.epub [--size palma|move] [--json]
```

`pdf-to-epub` prints (or writes) a JSON report and exits with code 2 when it gives up, with
the reason on stderr. `html-to-epub` fetches the page and its images with size and time caps,
writes the EPUB and `<out>.report.json`, and exits with code 1 when it gives up.

## Node API

```ts
import { readFile, writeFile } from "node:fs/promises";
import { convertPdf } from "@vermicell/pdf-to-epub";

const result = await convertPdf(new Uint8Array(await readFile("book.pdf")), {
  metadata: { title: "Frankenstein", authors: [{ name: "Mary Shelley" }] },
});
if (result.gaveUp) {
  console.error(result.gaveUp.code, result.gaveUp.message); // keep the PDF instead
} else {
  await writeFile("book.epub", result.epub);
}
```

```ts
import { convertHtml } from "@vermicell/html-to-epub";
import { fetchPage, nodeImageFetcher } from "@vermicell/html-to-epub/node";

const page = await fetchPage("https://example.org/some/article");
const result = await convertHtml({ html: page.html, url: page.url, fetchImage: nodeImageFetcher() });
if (!result.gaveUp) await writeFile("article.epub", result.epub);
```

```ts
import { narrowEpub, PALMA } from "@vermicell/epub-narrow";

const { epub, report } = narrowEpub(epubBytes, { screen: PALMA });
```

The converters never throw for a bad input: anything that goes wrong becomes a give-up with a
code and a message. The same input and options give the same EPUB bytes.

In Node, pdf.js finds its CMaps, standard font data and WebAssembly decoders inside the
installed `pdfjs-dist`; no options are needed.

## In the browser

Run the PDF converter in a module Web Worker so the page stays responsive:

```ts
// convert.worker.ts
import "@vermicell/pdf-to-epub/worker"; // serves conversion requests on import
```

```ts
// main thread
import { convertInWorker } from "@vermicell/pdf-to-epub/client";

const worker = new Worker(new URL("./convert.worker.ts", import.meta.url), { type: "module" });
const result = await convertInWorker(worker, pdfBytes, { onProgress: console.log, signal });
```

The PDF's buffer is transferred to the worker (pass a copy to keep it); aborting `signal`
cancels the conversion.

**Bundler setup.** pdf.js needs data files (CMaps for CJK text, standard font metrics, image
decoders as WebAssembly). The package ships them under `assets/pdfjs/`, with Liberation Sans
(SIL OFL) under `assets/liberation/` for Helvetica, and loads each one with
`new URL("../../assets/…", import.meta.url)`, the asset pattern that Vite and
webpack 5 follow, copying the files into the build. With Vite, set `worker: { format: "es" }`. If your bundler does not follow the pattern, serve those folders
yourself and pass their URLs:

```ts
convertInWorker(worker, pdfBytes, {
  pdfjs: { cMapUrl: "/pdfjs/cmaps/", standardFontDataUrl: "/pdfjs/standard_fonts/" },
});
```

`html-to-epub` uses the browser's `DOMParser` there (and `linkedom` in Node), and takes a
`fetchImage` function so you decide how images are fetched.

## Limits

- **No OCR.** A scanned PDF has no text to work with; the converter says so and gives up.
- **It gives up rather than make a bad book.** When a PDF would read badly as an EPUB
  (scanned pages, garbled or broken fonts, heavy maths, vertical text, slides, layouts it
  cannot order), `pdf-to-epub` returns a give-up with a code and the rule that fired, so the
  caller can keep the PDF. `html-to-epub` gives up on blocked pages, paywalled excerpts and
  pages with no article.
- Output quality varies with the input. See
  [packages/pdf-to-epub/docs/limits.md](packages/pdf-to-epub/docs/limits.md) for what is
  known to go wrong, and [rules.md](packages/pdf-to-epub/docs/rules.md) for every rule.

## How it was built

The converters were written with AI coding agents, in rounds of measured improvements. Each round
targeted one class of failure found on real documents, made a change, and was measured
before it was merged: the change had to leave zero documents worse on a scoreboard of
documents with hand-checked truth, and to improve a large set of real PDFs and web pages.
Round names (such as `WP-BH`) and rule ids (such as `W-83`) in the code and docs come from
that process: [METHOD.md](METHOD.md) describes the method, and [ROUNDS.md](ROUNDS.md) logs
every round.

The public part of that measuring kit is in [`bench/`](bench): a corpus of redistributable
books, papers and non-English PDFs that a script rebuilds, their truth files, and the
scoreboard that gates changes.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). If you work with an AI coding agent, point it at
[AGENTS.md](AGENTS.md). Please report security problems as described in
[SECURITY.md](SECURITY.md), not in public issues.

## Licence

Apache-2.0; see [LICENSE](LICENSE) and [NOTICE](NOTICE). The pdf.js data files under
`packages/pdf-to-epub/assets/pdfjs` and the fonts under `packages/pdf-to-epub/assets/liberation`
keep their own licences (listed in NOTICE).
