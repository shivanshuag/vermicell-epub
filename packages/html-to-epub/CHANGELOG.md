# Changelog

## 0.1.0 (unreleased)

- First public release: `convertHtml`, which turns a saved web article (its HTML and its
  address) into a clean EPUB 3, the same bytes in the browser (DOMParser) and in Node
  (linkedom), or gives up with a reason (`no-article`, `too-short`, `mostly-links`,
  `paywalled`, `blocked`, `bad-input`).
- Clean-up before and after Mozilla Readability, metadata from JSON-LD, OpenGraph, meta tags
  and the visible page, a strict XHTML sanitiser, pop-up footnotes, embeds as links, discussion
  threads, multi-page articles merged into one book, and wide tables fitted to a small screen.
- Images through a `fetchImage` function the caller passes in, re-encoded (WebP, AVIF and SVG
  included); a lead-image or title-card cover.
- `convertDocument`, for a whole HTML document (a word processor file or Markdown already
  turned into HTML): no clean-up or give-ups, a title block and title card, chapters split at
  top-level headings, pictures only from `data:` URIs or bytes the caller passes, lines kept
  as written where marked `data-h2e-lines`.
- Pictures over 64 megapixels are left out before decoding.
- Boxes set among the article's paragraphs (sidebars, notes on method, fact boxes, docs notes)
  are kept and set off as boxes; before, Readability and the boilerplate rules dropped them.
- Node helpers in `./node` (`fetchPage`, `nodeImageFetcher`, `cachedFetcher`, `decodeHtml`) and
  the `html-to-epub` command.
