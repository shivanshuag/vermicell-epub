# Changelog

## 0.1.0 (unreleased)

- Line-art pictures (equations, diagrams, charts) wider than the text column are shrunk to it,
  keeping every thin stroke two pixels thick, so a reader's own shrink no longer drops minus
  signs and fraction bars; new option `pictureWidthPx`, report counts `images.shrunk` and
  `images.shrunkDetails` (W-1400 to W-1403).

- First public release: `narrowEpub` (wide tables as row blocks, figures widened or turned,
  code wrapping, fixed widths, floats and columns removed), with a report that maps each
  rewritten element between the two copies; `fit` (table fitting for a 6-inch screen, shared by
  both converters) and `spine` entry points; the `epub-narrow` command.
