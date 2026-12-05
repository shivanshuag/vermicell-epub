# epub-narrow

Rewrites a standard EPUB for a narrow, tall reading screen (about 30-40 characters a line, such
as a phone-shaped e-reader). It is pure TypeScript with no file system or network access, so it
runs in Node and in the browser.

Each step runs only where the book needs it:

1. Wide tables become one block per row ("Column: value" lines); layout tables are unwrapped.
2. Figures drawn at part of the width are widened when their labels need it; figures can be
   turned a quarter turn onto their own page (`turnFigures`, off by default); equations that
   would be too small to read are reported.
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
`"code"`, `"layout"`), `labelSeparator` (default `":"`) and `turnFigures`.

The report counts what each step did, lists warnings, and maps each rewritten element to where
it went (`structure`), so a reader app can keep one reading position across both copies.

`@vermicell/epub-narrow/fit` exports the table-fitting pass the two converters use to fit
tables to a 6-inch screen, and `@vermicell/epub-narrow/spine` reads an EPUB's spine.

## Command line

```sh
npx @vermicell/epub-narrow in.epub out.epub [--size palma|move] [--json]
```

## Licence

Apache-2.0.
