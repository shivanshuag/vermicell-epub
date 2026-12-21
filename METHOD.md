# How the Vermicell EPUB converters are built

The converters in this repository were written by AI coding agents, working in measured
improvement rounds. People set the goals, chose what to measure, decided between options and
looked at the results; the agents wrote the rules, the code, the tests and the measuring tools,
and each round's change was merged only when the measurements said it helped and harmed
nothing. This page describes that method, the sets of documents it was measured on, and its
limits. [ROUNDS.md](ROUNDS.md) logs every round.

The [continuous improvement guide](docs/continuous-improvement.md) describes the planned
loop and its prerequisites, from an ideal EPUB specification through versioned baselines.

## Rules first

Every behaviour of the PDF converter is a numbered rule in
[packages/pdf-to-epub/docs/rules.md](packages/pdf-to-epub/docs/rules.md), with an id such as
`W-83`. A rule says what it detects, what it does, why, and how it could go wrong. The rules were
written before the code, and the code was written from them: each stage cites the ids it
implements, and a change to a rule is a dated paragraph under it (`*(Changed in WP-AQ.)*`), so
the document is the history of every decision. Every numeric limit is a named constant with a
row in [docs/limits.md](packages/pdf-to-epub/docs/limits.md): what it measures, its unit, the
rule that uses it and where its value came from.

## A round

Each round followed the same loop:

1. **Find the biggest cause of failure.** Convert the open development documents (below), let
   the automatic judge sort the failures into classes, and look at the worst ones: the EPUB, the
   PDF page beside it, and where in the pipeline the text went wrong. Group failures by cause,
   not by symptom, and take the cause that spoils the most documents.
2. **Write a general rule.** Describe the fix in `rules.md` with the next free `W-` id, then
   implement it. A rule must describe the page (a share of the body size, of the lines, of the
   pages), never a particular file, publisher or site.
3. **Add tests.** A small synthetic case for the rule, built in the test, plus a corpus case
   when one exists.
4. **Measure** against the gates below, and look at the changed documents by eye.

Several rounds ran at a time on parts of the code that did not overlap, each in its own working
copy, and each was rebased and measured again before it was merged.

## The gates

A change is merged only when it passes all of these:

- **The scoreboard: 0 documents worse.** The public corpus in [`bench/`](bench) has
  hand-checked truth for each document (text, headings, notes, figures, tables). The
  scoreboard scores every document on many numbers; no number on any document may get worse.
  A quick tier of about 20 documents is used while working, and the full board once at the end.
- **The sample check: 0 documents worse.** A fixed sample of about 250 documents, drawn once
  from the open dev set across its kinds and categories, is converted and judged against the
  last accepted run. Every document whose outcome changed is listed; none may be worse.
- **Reach.** A new rule must reach at least 5 files from at least 3 publishers on the open
  sets. A rule that fixes one document, or one publisher's house style, is not merged; it waits
  until more documents need it.
- **No overfitting.** No document, publisher or site names in code, tests or rules, and no
  numeric limit tuned to make one file pass. Limits were audited for this more than once: each
  limit's margin was measured over the dev set, values were nudged up and down to see whether
  outcomes fell off a cliff, and exact-looking numbers were replaced by ones derived from the
  document's own measures ([docs/limits.md](packages/pdf-to-epub/docs/limits.md)).
- `typecheck`, `lint` and every test pass, and output stays deterministic (same input, same
  EPUB bytes), so "nothing changed" can be checked hash by hash.

## The document sets

- **The scoreboard corpus** (public, in [`bench/`](bench)): redistributable books typeset from
  public-domain texts, openly licensed papers, non-English PDFs and openly licensed web pages,
  with their truth files and scorers. Anyone can rebuild it and run the gate.
- **Open dev sets** (not redistributable, so not in this repository): fetched PDFs and saved web
  pages of reading material from many publishers and sites. The first holds 1,681 files:
  PDFs of books, papers and reports, and saved web articles. A second came from publishers
  that gave the first nothing, and a third, the wide set, holds 258 press books, magazines,
  reports, papers, manuals and theses from 55 more publishers. These are the documents rounds
  diagnose and fix.
- **Multilingual sets**: born-digital PDFs in Hindi, Arabic, Chinese, Japanese and other
  languages, split into an open half for development and a closed half.
- **Closed sets**: a held-out set, set aside early on, and later a proof set and a final set
  fetched from publishers in no other set. No round ever opens, converts, renders or inspects
  their files or per-file results; they are run only after merges, and only their aggregate
  rates are read. Maintainers may also run a pull request on private documents that are never
  used for development, reporting only aggregate scores. The final set is run once, at the end. A bad rate on a closed set
  means finding the cause on the open sets.

The open sets were labelled, and rates are reported over reading material only: forms and
other files that are not meant to be read through are left out.

## Missing text is the worst failure

A reader can live with a plain heading or a picture of a table; they cannot live with a
paragraph that silently vanished. So:

- **The drop ledger.** Every rule that removes text (running heads, page numbers, watermarks,
  hidden duplicates) records what it dropped and why in a ledger that comes with the report
  (W-150). The `content-lost` check then takes the PDF's words, removes the EPUB's words and the
  ledger's, and calls anything left unexplained a loss.
- **Give up with a reason rather than ship a bad book.** When the result would read badly
  (no text layer, broken fonts, scrambled order, heavy maths), the converter returns a give-up
  with a code and the rule that fired, so the caller can keep the PDF. A wrong give-up counts as
  a failure too, and many rounds were spent turning give-ups into good books.

## By-eye checks

Numbers miss things, so changes were also looked at as a reader sees them: EPUBs were opened
in KOReader, the e-reader software, and each round handed back screenshots of the PDF page
beside the EPUB page, before and after its change, which were looked at before the round was
merged.

## Results over time

Aggregate rates from the development history. "Reads well" means the automatic judge found no
serious problem in a document that is reading material. The judge and the labels were improved
between these points (each fix made it stricter or fairer), so the rows show the state at each
date and are not one clean trend.

| date | set | documents that read well |
| --- | --- | --- |
| 2026-11-21 | first open dev set (PDFs) | 44.4 % |
| 2026-11-21 | held-out set (PDFs) | 50.5 % |
| 2026-11-22 | held-out set (PDFs) | 221 of 368 (60 %) |
| 2026-11-25 | first open dev set (text PDFs) | about 73 % |
| 2026-11-25 | held-out set (text PDFs) | about 75 % |
| 2026-11-25 | proof set (text PDFs), first run | 134 of 239 (56 %) |
| 2026-11-25 | proof set (text PDFs), after rounds on the wide set | 163 of 239 (68 %) |
| 2026-11-26 | proof set (text PDFs) | 168 of 239 (70 %) |
| 2026-12-05 | held-out set (PDFs) | 77.2 % |
| 2026-12-05 | held-out set (PDFs and web articles) | 86.9 % |
| 2026-12-05 | closed multilingual set (PDFs in other scripts) | 44.9 % |

The gap between the dev and proof sets on 2026-11-25 is why the wide set was made: the first
dev set was too narrow, and rounds after it worked on documents from many more publishers.

## Honest limits

- **No OCR.** A scanned PDF has no text layer; the converter says so and gives up.
- **The automatic judge overstates quality.** By-eye checks found books the judge passed with
  broken text layers or blank pictures; the judge was fixed for those, but it still cannot see
  everything a reader sees, so "reads well" rates are upper bounds.
- **Published numbers are aggregates.** The dev and closed sets cannot be shared, so only
  their rates can be; the public scoreboard is small by comparison.
- Known failures are listed in [docs/limits.md](packages/pdf-to-epub/docs/limits.md) and the
  package READMEs.
