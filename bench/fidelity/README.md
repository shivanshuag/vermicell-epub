# Comparing content fidelity

Measure what changed between two EPUBs of the same document, even when both pass the
[PDF scoreboard](../README.md). Keep the same source text and answer keys on both sides.
The comparison consumes saved outputs. It never converts, corrects or guesses missing text.

## Setup

From the repository root, use Python 3.12 with a native RapidFuzz wheel. Install the environment
on a filesystem that allows native modules to load. PDF references also require the
`pdftotext` command. Use the same executable and version for every comparison.
For plain UTF-8 references Python and the wheel suffice.

```sh
python3 -m venv bench/.work/venv
. bench/.work/venv/bin/activate
python -m pip install -r bench/fidelity/requirements.txt
python -m unittest discover -s bench/fidelity
```

## Compare the public PDF corpus

Run the [full scoreboard](../README.md#running-it) on each revision with identical inputs
and separate, empty `BENCH_WORK` directories. From a checkout with the same built PDF corpus,
replace `BEFORE_WORK` and `AFTER_WORK` with those directories.

```sh
python bench/fidelity/corpus.py BEFORE_WORK AFTER_WORK > bench/.work/manifest.jsonl
python bench/fidelity/compare.py bench/.work/manifest.jsonl --out bench/.work/comparison --jobs 2
```

The manifest builder reads the conversion reports, records refusals and carries over drop
counters, required chapter labels and paragraph probes where available. Missing inputs or
contradictory reports fail the build. Keep the manifest local because it includes absolute
paths and answer keys. The paper and language groups include multiple conversion modes for
the same source. Use group results to distinguish them. Overall totals count conversion
pairs, including repeated sources.

## Use your own inputs

Create a UTF-8 file with one JSON object per line. Relative paths resolve beside the manifest.
Each row requires a unique `id`, a `reference`, and both `before` and `after`. Use JSON
`null` only for a known conversion refusal. Supply a separate pair for each edition.
The optional `group` defaults to `default`.

```jsonl
{"id":"chapter","group":"standard","reference":"chapter.txt","before":"old.epub","after":"new.epub","truth":{"headings":["Results"],"nav":["Results"],"expressions":["x − 2"],"tables":[[["Time","Count"],["May","12"]]]}}
{"id":"form","reference":"form.pdf","before":null,"after":"form.epub","ledger_after":{"words":2,"drops":1}}
```

For short texts with a checked transcription, run an exact comparison.

```sh
python bench/fidelity/compare.py pairs.jsonl --out bench/.work/checked --exact --jobs 1
```

- A `.pdf` path invokes `pdftotext -enc UTF-8` in its default reading order. Override the
  executable with `--pdftotext PATH`. Other paths contain UTF-8 text, with an optional BOM.
  Use trusted inputs. A missing file, invalid EPUB or extraction failure aborts the run.
- Prefer independently checked text in the intended reading order for absolute fidelity.
  A PDF text layer is a proxy. Its line breaks, column order, repeated headers, glyph
  mapping, ligatures and bidirectional order can disagree with the intended text. A better
  EPUB can raise the error rate against a poor reference. Keep reference provenance and
  extraction settings alongside the report. No OCR or image recognition is involved.
- `--jobs` accepts 1 (default) or 2. Use one worker for large books. With `--exact`,
  alignments exceeding the supported size fail instead of switching to bounded alignment.
  In default mode, check the bounded counts before interpreting small differences.
- `--samples N` optionally records up to N primary alignment edits per side in each
  result, including zero-based reference and output offsets and Unicode code points.
  **Code points reveal source text.** Only enable samples on material you may inspect.
  Even with the default of zero, choose safe identifiers, group names and counter names.

## Reading the results

Choose a new output directory on each run. `results.jsonl` is flushed in completion order.
Join on `id` rather than line position. `summary.md` gives a compact comparison and
`summary.json` signals a completed run. A partial results file can survive an error.

- `overall` and each entry in `groups` contain `all` and `paired` totals. In `all`, a
  refusal has empty output, so every reference character is missing. A correct safety
  refusal therefore has high error. Read the regular scoreboard for refusal correctness.
  `paired` isolates changes where both sides emitted an EPUB. Empty or whitespace-only
  references are counted as `empty_reference` and excluded from text and structure scores.
- Character error rates are total edits divided by total reference characters. Large books
  carry proportionally more weight. Insertions can take the rate above 100%. Literal,
  whitespace-collapsed and reflow-aware scores use separate denominators. See
  [character metrics](metrics.md) for normalization, edit bounds and inventory measures.
- The reader takes body text in spine order with block separators. It excludes navigation
  documents, hidden elements, drawing contents and image alternatives. Literal comparison
  is against this extracted text. CSS, rendering, glyph positioning and visual correctness
  require separate checks.
- `book_*` counts describe the EPUB itself, including headings, links, navigation,
  scripts, lists, notes, math, images and tables. Higher counts alone do not establish
  correctness. Optional `ledger_before` and `ledger_after` map names to nonnegative
  integer counts, reported under `ledger_*`. Drops never lower the edit count.
- Optional `truth` arrays supply expected headings, nav labels, captions, superscripts,
  subscripts, expressions, passages or tables. Tables nest rows, which nest cell strings.
  Structural labels use canonical composition and collapsed whitespace while preserving
  case and punctuation. Literal probes in the body can include unmarked expressions.
  Compare `*_matched` to `*_expected` for coverage, and `*_ordered` for matches in
  sequence. A repeated label consumes one occurrence. Tables also score rows and cells.
  Precision against `*_actual` only makes sense with exhaustive keys. Probe counts cover
  the requested strings only. A matching expression does not prove mathematical equivalence.
- `changes` counts documents where each measure went higher, lower or stayed the same,
  treating a missing counter as zero when present on the other side. Directional measures
  also report better and worse. Review per-document changes even if aggregate totals agree.

## Checking a release

Add `--fail-on-regression` to either comparison command to exit with status 2 after
writing all reports if any scored pair has more primary edits, fewer ordered matches
against any supplied structure key, more broken body links or more broken navigation
targets. Improvements in another document cannot cancel a flag. Raw object counts,
ledger totals and empty references never trigger the check.

Every completed run writes `regressions.json`, mapping flagged IDs to positive
counts of additional errors or lost ordered matches. An empty object means no flags.
Without the option the same findings are reported and the command succeeds.
Check for a fresh `summary.json` to distinguish a completed comparison from invocation
or input errors. Review flags against the original document, particularly when a PDF
extractor supplies the reference or a bounded alignment contributes to the score.
