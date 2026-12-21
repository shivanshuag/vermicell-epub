# Continuous improvement for EPUB conversion

The existing public scoreboard, in-repo checks and content fidelity comparison can
diagnose conversion failures today. The proposed continuous improvement loop depends on
four prerequisites, in this order.

1. Agree on the ideal EPUB specification, including required content, reading order,
   semantics, legibility, allowed fallbacks and when a refusal is appropriate.
2. Have a reviewer verify independent, source-based ground truth against that specification.
3. Calibrate the benchmark with known passes, failures and borderline cases. Review false
   positives, missed failures and unscored cases before accepting the measurements.
4. Record versioned baselines with the reviewed truth and calibrated benchmark, using
   frozen inputs, checker versions and conversion settings.

Once those prerequisites are met, run one round per failure class. Use the
[development method](../METHOD.md) and [contribution rules](../CONTRIBUTING.md) to decide
what qualifies for review, and record the result in [the round log](../ROUNDS.md).

## Diagnose and prioritize

Convert the open development set with fixed options. Triage findings by severity and
affected documents, then sample across layouts, producers and languages. Prioritize silent
content loss, wrong reading order and broken meaning. Weigh reach, reader impact and the
risk of collateral damage. Keep false refusals visible among the failures.

Compare the original page, the EPUB's XHTML in spine order and a rendering on a narrow
screen. Check navigation targets, references, captions and the paragraphs around the
failure. For PDF, follow the intermediate data with `convertPdf`'s `inspect` option
until the first stage that loses or misclassifies the element. Group findings by that
cause. State the smallest general rule that addresses it and the cues that should leave
similar-looking material alone. Write the PDF rule before its implementation, document
any limits and use document-relative measures where possible. Test positive cases and
near misses on synthetic fixtures or redistributable inputs. Show reach across producers
using the development sets and the criteria in the [development method](../METHOD.md#the-gates).

## Specify the ideal EPUB and review the ground truth

Use source markup or checked transcription when available. Read the rendered source to
verify text, section hierarchy, reading order, role, associations and links. For each
sampled element, give it a stable source locator and record the intended disposition
before looking at converter output. Have a reviewer resolve disagreements against the
specification and source. Preserve the provenance and revision of the answer key.
Mark uncertain or out-of-scope regions explicitly and report that coverage.

Allow equivalents that a reader can actually use. A table can reflow into labelled
row blocks if all cells and header associations survive. An equation can be semantic
markup or an anchored visual fallback if the crop contains all terms, is legible at the
target size and supplies the required alternative text. Specify which representations
are acceptable for the element and how to verify each. Check both XHTML semantics and
rendered appearance. A PDF text layer can help locate passages, with a separate review
for reading order, repeated furniture, glyphs and any content carried visually.

Keep editorial exclusions in the answer key. Identify the source occurrence and why it
may disappear, such as a repeated folio, running head or page decoration. The converter's
drop ledger records actual actions and their reasons. Match those actions back to source
occurrences. A ledger entry alone cannot justify omission, and an exclusion applies only
to the marked occurrence. Check that any text carried into a picture is present and
readable there. Report unexpected loss, unexpected retention and unaccounted ledger
entries separately.

## Measure through complementary checks

Use the in-repo checks to diagnose text conservation, order, structure, links and visual
defects, and run EPUBCheck through the public scoreboard. Review representative pages
in a real reader with a fixed viewport, font and settings. Record the failed check and
location, the relevant excerpt or screenshot where sharing is permitted, and the
specific reader-visible change. Use the [content fidelity benchmark](../bench/fidelity/)
for additional before/after text and structure evidence.

The planned benchmark work ports general Reads Well checks incrementally to [ReflowBench](https://github.com/shivanshuag/reflowbench).
Start with checks whose intended result can be judged independently from redistributable
source material. Add independent editorial dispositions and compare accepted outcomes per
element. Document what each check measures, the input it needs, where it abstains and
which outputs satisfy it. Validate each port with known passes, failures and borderline
examples, then review differences when both checks run on the same open outputs. Keep
the existing internal checks in use, including checks that use pipeline evidence and
the actual drop ledger. ReflowBench provides an additional cross-converter view.

Report eligible inputs, attempted conversions, successful EPUBs, refusals with their
reasons, missing runs and errors. Count appropriate and wrong refusals separately and
report which inputs and elements each check covered. Compare both sides on the same
inputs, including refusal transitions. Pairwise EPUB metrics apply to the conversions
and elements that have the required evidence. Always expose their denominators.

## Compare, review and close a round

Pin the before and after revisions, fixture and truth versions, check versions, toolchain,
options and reader settings. Save outputs and reports to separate directories. If a check
or its answer key changes, run both converter revisions with the new version and record
the scoring change separately. Follow the [method for independent evaluation
and aggregate reporting](../METHOD.md#the-document-sets).

For the diagnostics available today, prepare the corpus from the repository root and EPUBCheck as described in the
[benchmark setup](../bench/README.md#running-it). Substitute a shareable PDF and EPUB
for the example paths.

```sh
export NODE_OPTIONS=--conditions=vermicell-source
node packages/pdf-to-epub/test/checks/cli.mts --convert example.pdf --json
node packages/pdf-to-epub/test/checks/cli.mts example.epub --pdf example.pdf --json
node bench/articles/run.mts --offline
node bench/articles/score.mts
node bench/pdf/scoreboard.mts --convert --quick --jobs 2
BENCH_WORK=bench/.work/round-before node bench/pdf/scoreboard.mts --convert --jobs 2
BENCH_WORK=bench/.work/round-after node bench/pdf/scoreboard.mts --convert --jobs 2
pnpm typecheck && pnpm lint && pnpm test
```

Run the two full commands on their respective revisions, from fresh output directories.
These commands exercise the existing scoreboard and its diagnostics.
Generate article outputs for each revision as required by the scoreboard. Check the
reported coverage since missing PDFs can be skipped. The no-key check command exits 1
on findings and 2 when conversion gives up. Its conversion mode also checks bleed and
uses the actual drop ledger when checking content loss.

Require zero worse on the public scoreboard and the fixed development sample described
in the method. Review every changed outcome and new per-element regression, even if
overall scores improve. Confirm expected gains, guard against regressions on similar
material and verify deterministic output. Have a reviewer inspect the rule, evidence
and before/after pages, including fallback and refusal cases when they changed. Update
the scoreboard floor only after the full comparison passes and record any unresolved
limits in the rule documentation.

Use this evidence record in review and summarize the outcome in `ROUNDS.md`.

```text
Round, date, scope, rule ids:
Failure class, priority, first faulty stage, affected inputs:
Source and answer key provenance, intended dispositions, accepted equivalents:
Before/after revisions, toolchain, settings, corpus, truth and checker versions:
Reproduction commands and output locations:
Coverage, refusals, exclusions, and unresolved cases:
Per-document and per-element deltas, including ledger findings:
Rendered examples and reader settings:
Generality evidence and near misses:
Quick/full scoreboard, fixed sample, other checks and determinism:
Reviewer, decision and remaining limits:
```
