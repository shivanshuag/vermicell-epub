# Changelog

## 0.1.0 (unreleased)

- A Thai, Lao, Khmer or Burmese phrase in a table's cell may break between letters when the columns
  are measured, as Chinese and Japanese text may (W-2098).
- Tables as row blocks: the values of columns under one heading are divided by " · ", a value
  that spans columns names all their headings, and pictures set side by side are written one
  after the other, each with its notes (W-2015 to W-2017).
- Books with pictures convert in about 40% less time, with the same bytes. The report's
  `figures[].modes` rates `dense` only when that is the `turnFigures` mode asked for.

- Line-art pictures (equations, diagrams, charts) wider than the text column are shrunk to it,
  keeping every thin stroke two pixels thick, so a reader's own shrink no longer drops minus
  signs and fraction bars; new option `pictureWidthPx`, report counts `images.shrunk` and
  `images.shrunkDetails` (W-1400 to W-1403).

- A photo in a table's cell (`data-kind="photo"`) is counted as half a line, so a table of
  photos is set as row blocks on a pocket screen rather than with thumbnails.

- A table taken apart keeps the ids of its rows and sections, so links to them work; narrowing a
  book twice returns it unchanged (W-1993).

- First public release: `narrowEpub` (wide tables as row blocks, figures widened or turned,
  code wrapping, fixed widths, floats and columns removed), with a report that maps each
  rewritten element between the two copies; `fit` (table fitting for a 6-inch screen, shared by
  both converters) and `spine` entry points; the `epub-narrow` command.
