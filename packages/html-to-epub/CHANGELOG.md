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
- SVG pictures (charts and maps drawn in the page, SVG files) are drawn as PNG after cleaning,
  at twice their size on white, so a book holds no SVG; an SVG wrapping one picture gives back
  that picture. The drawing comes from `options.renderSvg`: the browser's own renderer by
  default, `nodeSvgRenderer()` in `./node` (@napi-rs/canvas, optional, with Arimo bundled for
  the text; style sheets are written as attributes and markers as shapes first, which Skia
  needs); with none, the SVG is kept and `report.warnings` says so. Drawn pictures are
  compressed at deflate level 6 (three times faster than 9 for a few per cent more bytes), and
  the PNG encoder's filter choice is faster, with the same bytes.
- Emoji in the body that e-reader fonts lack (those outside the Basic Multilingual Plane) are
  written as text: dropped where they decorate, named where they stand for a word
  ("[red circle]"), and named in code and when alone in a block. Before, each showed as "?".
- AVIF pictures are decoded (`options.decodeImage`: the browser's own decoder by default,
  `nodeImageDecoder()` in `./node`) and stored as JPEG or PNG; before, they were dropped.
- A preview card for a picture file that shows the picture as a box's background becomes a
  figure of that picture; a picture-only link to an offer (a campaign or discount code in its
  address) is removed.
- A picture that comes out under 300 px wide is replaced by the larger copy its page offers
  (a linked picture file, a large-file data attribute, the address without its size, or the
  picture's own page on the article's site through the new `options.fetchPage`, with
  `nodePageFetcher()` in `./node`), when that copy is the same picture, at least 1.5 times as
  wide, and not a picture the book has already.
- Pictures from a site that answers "too many requests" are no longer lost: the site is given time
  (its Retry-After, or a growing wait) and then asked slowly, while other sites go on. A picture
  that is not there is asked for once. All pictures of a book share one time limit
  (`limits.imageTimeMs`, 180 s), and `report.imagesNotFetched` counts those that did not come. A
  `fetchImage` that throws `pictureFailure(response)` gives the converter what it needs for this;
  `nodeImageFetcher()` now throws a `FetchError` where it gave null.
- The line under the headline (a standfirst, a subtitle, an abstract with its heading) is kept
  wherever the page sets it; before, only a paragraph that ends like a sentence was.
- A manual page made of a row of headed sections keeps all of them; before, one section, or one
  large table, could be taken for the whole page.
- The caption set right after the lead picture's figure or link is read as its caption.
- Square brackets, braces, bars and backslashes in a link's address are written as their codes.
- A news page saved after it scrolled on into other stories keeps its own story only; before, another
  story could stand under the headline.
- A picture that is itself the button that enlarges it is kept, a gallery of them comes with its
  captions, and a plain box of a picture and its caption is set as a figure.
- A picture whose page marks it for lazy loading is no longer replaced by its blurred preview.
- Long pages with many paragraphs convert faster.
- The text's own column stays although its class says "sidebar", as do quotes written as asides, a
  wiki portal's notes, and an article inside a form round the whole page.
- Pictures that link to their own full file, with its name and size printed, stay.
- An author's name no longer comes with its label, a date or a role.
- Cards of other stories after the text, sign-up boxes, and links or words of controls that close a page no
  longer stand in the book; each piece removed is listed in the report.
- A figure that shows the same picture twice shows it once.
- An author named "Von Miller" or "By Hallman" in the page's data keeps the whole name.
- "15 min" in a recipe and a dash in an element of its own between two numbers ("89–90") are kept.
- A section heading named by its own word ("Community") stays when only a short sentence follows it.
- A list put back into the text no longer repeats paragraphs that had stayed, and sub-notes ("2.1") are
  written once, after their note.
- Formulas set as pictures in a caption are no longer shown a second time above it.
- A line under a picture that is the picture's own description is its caption, not a paragraph.
