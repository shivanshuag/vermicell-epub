# epub-narrow

Rewrites a standard EPUB for a narrow, tall reading screen (about 30-40 characters a line, such
as a phone-shaped e-reader). It is pure TypeScript with no file system or network access, so it
runs in Node and in the browser.

Each step runs only where the book needs it:

1. Wide tables become one block per row ("Column: value" lines); layout tables are unwrapped.
2. Figures drawn at part of the width are widened when their labels need it; figures can be
   turned a quarter turn onto their own page (`turnFigures`, off by default); equations that
   would be too small to read are reported. Equations, diagrams and charts wider than the text
   column are shrunk to it, keeping thin strokes (see "Line art" below).
3. Preformatted code wraps, and long words (URLs, identifiers) may break.
4. Fixed widths, floats and multiple columns wider than the screen go; side-by-side figures
   stack.

The text is never changed, and metadata, contents, links, notes and the page list are kept.

## API

```ts
import { MOVE, narrowEpub, PALMA } from "@vermicell/epub-narrow";

const { epub, report } = narrowEpub(epubBytes, { screen: PALMA });
if (report.unchanged) {
  // nothing needed rewriting; `epub` is the input itself
}
```

Options: `screen` (a `Screen`: width and height in pixels, dpi, body font size; `PALMA` and
`MOVE` are presets, the default is `PALMA`), `skip` (steps to leave out: `"tables"`, `"images"`,
`"code"`, `"layout"`), `labelSeparator` (default `":"`), `turnFigures` and `pictureWidthPx`
(the width line-art pictures are shrunk to; default the screen's text column, 0 for never).

The report counts what each step did, lists warnings, and maps each rewritten element to where
it went (`structure`), so a reader app can keep one reading position across both copies.

`@vermicell/epub-narrow/fit` exports the table-fitting pass the two converters use to fit
tables to a 6-inch screen, and `@vermicell/epub-narrow/spine` reads an EPUB's spine.

## Line art

A reader shrinks a picture wider than its text column by dropping rows and columns of pixels
(KOReader's default "fast" image scaling does this): a stroke one or two pixels thick falls
between the pixels kept, so a minus sign goes, a plus reads as a minus and a fraction loses its
bar. Pictures that are line art are shrunk here first, to the column's width, in a way that keeps
every stroke:

- **W-1400** A line-art picture wider than `pictureWidthPx` (by default the screen's width less
  the reader's margins, `TEXT_WIDTH_SHARE`) is shrunk to it, its height in proportion. Each new
  pixel is the average of the source pixels it covers (each by the share it covers). Its shown
  size does not change (the reader fits it to the column either way), the file gets smaller, and
  a converter's pixel hints on the image (`data-px-per-pt`, `data-breaks`) are scaled with it. A
  grey result is written as a grey PNG of sixteen levels (as many as an e-ink screen shows); a
  result no smaller in bytes than the original is not used. *Could go wrong:* holding on a
  picture to see it whole shows the smaller copy; a screen wider than the one asked for shows it
  a little soft.
- **W-1401** Where a stroke crosses a new pixel, the pixel is at least 0.85 (`STROKE_KEEP`) as
  dark as the darkest pixel it covers, in that pixel's colour, so a thin line is not averaged
  away to a pale grey that a reader's next shrink rounds to white. Flat areas, of any shade, keep
  their shade. *Could go wrong:* thin strokes look a little heavier than in the original.
- **W-1402** Every pixel is at least 0.75 (`STROKE_FLOOR`) as dark as its neighbour to the left,
  above or above-left (as they were before this step, so nothing spreads further): every stroke
  is two pixels thick, so a reader's own shrink by down to one half (a screen about half as wide
  as the one asked for: one narrow copy serves several) still lands on it. *Could go wrong:*
  close strokes (dense hatching) can run together.
- **W-1403** Which pictures: equations, and figures a converter marked as a diagram, chart or
  table picture (`data-kind`), always; a figure marked as a photo never; an unmarked figure when
  it looks like a drawing: at least half of it paper (grey 224 or lighter) and at most 0.15 of it
  mid tones (between 96 and 224). PNG and JPEG only; the cover is never touched. *Could go wrong:*
  a photo of a document passes the tone test and is shrunk (it is still averaged, so it only
  looks a little darker in its thin lines).

## Command line

```sh
npx @vermicell/epub-narrow in.epub out.epub [--size palma|move] [--json]
```

## Licence

Apache-2.0.
