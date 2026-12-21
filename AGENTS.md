# Map for AI coding agents

This file is for AI coding agents (and people) working in this repository. Read
[CONTRIBUTING.md](CONTRIBUTING.md) too: what it says about pull requests applies to agents' work.

## Layout

| path | what |
| --- | --- |
| `packages/pdf-to-epub` | PDF to reflowable EPUB 3 on pdf.js; stages `src/stages/s1-*.ts` to `s19-*.ts`, run in order by `convertPdf` in `src/index.ts`; rules in `docs/rules.md`, limits in `docs/limits.md` |
| `packages/html-to-epub` | a saved web page (HTML and URL) to an EPUB 3 of the article; `convertHtml` in `src/index.ts`; Node helpers in `src/node.ts` |
| `packages/epub-narrow` | rewrites an EPUB for a narrow screen (tables, wide figures, code, long words); `src/fit.ts` is the table fit both converters use |
| `bench/pdf` | the PDF scoreboard: corpus build scripts, truth files, scorers, `scoreboard.json` (the floor) |
| `bench/articles` | openly licensed web pages with answer keys, and their scorer |
| `METHOD.md`, `ROUNDS.md` | how the converters were built, and the log of improvement rounds |

The packages stay browser-safe: only `node.ts`, `cli.ts` and `scripts/` may use Node APIs.
Inside the repository the packages import each other's TypeScript sources through the
`vermicell-source` export condition.

The [continuous improvement guide](docs/continuous-improvement.md) covers the existing
diagnostics and the prerequisites for the planned improvement loop.

## The PDF pipeline

`convertPdf(bytes, options)` runs these stages in order. `options.inspect(name, value)` is called
with the intermediate results (`pages`, `floats`, `layouts`, `blocks`, …; see `Inspected` in
`src/index.ts`), which is the easiest way to see what a stage did on a real file.

| stage | file (`src/stages/`) | what it does |
| --- | --- | --- |
| S1 | `s1-page-triage.ts` | page kind (text, image-only, blank, scanned) |
| S2 | `s2-characters.ts` (+ glyphs, small caps, drop caps) | text runs: geometry, rotation, Artifact tags, duplicates, spaces, ligatures |
| S3 | `s3-lines.ts` | runs into visual lines |
| S4 | `s4-book-triage.ts` | early book-level go or give-up |
| S5 | `s5-furniture.ts` | running heads, page numbers, watermarks |
| S6 | `s6-reading-order.ts` | rows, bands, columns, reading order per page |
| S7 | `s7-statistics.ts` | body size and font, line and paragraph pitch, margins |
| S8 | `s8-footnote-zones.ts` | the footnote zone apart from the body |
| S9 | `s9-paragraphs.ts` (+ `s9-screenplay.ts`) | lines into paragraphs, verse, code; typed screenplays laid out as scripts |
| S10 | `s10-block-types.ts` | block kinds: heading candidates, lists, breaks, contents entries |
| S11 | `s11-inline-styles.ts` | bold, italic, super- and subscripts, small caps |
| S12 | `s12-joins.ts` | paragraphs joined across pages and columns |
| S13 | `s13-hyphenation.ts` | line-end hyphens |
| S14 | `s14-headings.ts` | headings, chapters, levels, the contents |
| S15 | `s15-footnotes.ts` | note markers linked to notes |
| S16 | `s16-*.ts` | figures, images, tables, equations, references, title, language |
| S17 | `s17-quality.ts` | the quality gate: give up rather than ship a bad book |
| S18 | `s18-assemble.ts` (+ inlines, links) | blocks into the EPUB book, links |
| S19 | `s19-report.ts`, `s19-ledger.ts` | the conversion report and the drop ledger |

Extraction is in `src/extract/` (`pdfjs.ts` is the default engine), EPUB writing in `src/epub/`,
shared types in `src/types.ts`, shared limits in `src/constants.ts`.

## Rules come first

- Every behaviour of the PDF converter is a numbered rule in
  `packages/pdf-to-epub/docs/rules.md` (`W-83`, …). Before changing code, find the rule; to add
  one, write it there first with the next free `W-` id (what it detects, what it does, why, how
  it could go wrong), then cite the id in a short comment where the code lives. To change a rule,
  add a paragraph starting `*(Changed in …)*` under it.
- Limits are named constants (shared ones in `src/constants.ts`, others at the top of their
  stage file), each with a row in `docs/limits.md`. Prefer a limit derived from the document's
  own measures (body size, line pitch, shares of lines or pages) over a new fixed number.
- Known failures that are not fixed are in `docs/limits.md` and the package README.
- `html-to-epub`'s cleaning rules are described in its README and its code.

## Commands

Node 24 or later; pnpm (`corepack enable`).

```sh
pnpm install
pnpm build                      # tsc to each package's dist/
pnpm typecheck                  # tsc in every package
pnpm lint                       # Biome (npx biome check --write <path> fixes formatting)
pnpm test                       # vitest everywhere
npx vitest run packages/pdf-to-epub/src/stages/s9-paragraphs.test.ts    # one test file

# one file
node packages/pdf-to-epub/scripts/convert.mts in.pdf /tmp/out.epub /tmp/out.json
node packages/html-to-epub/scripts/convert.mts page.html --url https://example.org/a --out /tmp/a.epub
node packages/epub-narrow/scripts/narrow.mts in.epub /tmp/narrow.epub

# the scoreboards (bench/README.md); the corpus is built once with `pnpm bench:corpus`
export NODE_OPTIONS=--conditions=vermicell-source
node bench/articles/run.mts --offline && node bench/articles/score.mts
node bench/pdf/scoreboard.mts --convert --quick --jobs 2   # quick tier, while iterating
node bench/pdf/scoreboard.mts --convert --jobs 2           # full board, before review: 0 worse
```

The scoreboard prints every number that got better or worse and exits 1 if one got worse.

## Rules that bite

- **Rules must be general.** No file, document, publisher or site names in code or tests, and no
  numeric limit tuned to make one file pass. A rule that fixes one file and helps no other is
  not merged. Maintainers may run private checks on documents that are never used
  for development (reporting only aggregate scores), and closed sets are run after merges, so a
  rule tuned to the public corpus will show.
- **Missing text is the worst failure.** Any rule that removes text (furniture, duplicates,
  pictured text) must add what it drops to the drop ledger (W-150, `s19-ledger.ts`), or the
  `content-lost` check counts it as lost. Look for where the words went (`inspect`, the EPUB's
  XHTML) before deciding a check is wrong.
- **Give up with a reason rather than ship a bad book.** When the output would read badly,
  return a give-up with a code and the rule that fired; the caller keeps the original.
- **Deterministic output.** The same input and options give the same EPUB bytes (a fixed
  modification date). Compare SHA-256 hashes of EPUBs to show a change leaves output alone.
- **Only redistributable documents.** Never commit a PDF, web page or EPUB you do not have the
  right to redistribute; tests build synthetic input or use the `bench/` corpus.
- **Keep runs within the machine.** Conversions are CPU- and memory-heavy; keep `--jobs` at 1
  or 2 on a small machine.
- **Traps.** pdf.js time dominates; a crop cut from one larger render changes pixels, so it is
  not a free speed-up. Two columns with a narrow gutter can share baselines: measure a line
  against its own column, not the page. Producers mark body text as Artifact; check a line's
  tags when words go missing.
