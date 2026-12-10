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
- Pictures set among the article's paragraphs keep their place and their captions: a figure
  Readability left out between two kept paragraphs goes back, a caption inside a box whose own
  class names a caption is read, and a figure with no element named as its caption takes its
  own text beside the pictures. Before, those captions (and often the pictures) were lost.
- Pages that wrap their sections in custom elements (web components) keep their headings,
  paragraphs and lists; before, each section came out as one run-on paragraph.
- A section heading that shares most of its words with the title ("Try X" under "X does Y")
  is kept; only a heading that is the title again is dropped.
- A lone footnote whose link holds a superscript (`<a href="#note-1"><sup>1</sup></a>`) becomes
  a note; before, one such link was not taken for a notes system and its note was lost.
- Pages from a streaming server renderer (React) keep their article: the content sent later in
  hidden containers is moved into place as the page's script would, instead of being dropped
  as hidden with only the placeholder left.
- Less text lost: list and gallery items that set sentences and bold labels loose between
  line breaks keep them, and items holding a definition list keep its terms (before,
  flattening the items kept only their headings and paragraphs, so a docs page's option
  names went); a sidebar set between an essay's sections, written as loose text, or with
  "login" in its table is kept; headings and lists marked "paywall" like the paragraphs
  around them stay; a section whose id is made from its heading ("import-related-...") is no
  longer dropped as a "related" box.
- Node helpers in `./node` (`fetchPage`, `nodeImageFetcher`, `cachedFetcher`, `decodeHtml`) and
  the `html-to-epub` command.
