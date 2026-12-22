# Changelog

## 0.1.0 (unreleased)

- First public release: `convertPdf`, which turns a PDF into a reflowable EPUB 3 through
  stages S1 to S18 (page triage, characters, lines, furniture, reading order, paragraphs,
  joins, hyphenation, headings, footnotes, floats, tables, equations, references, quality
  gate, assembly), or gives up with a reason (`scanned`, `garbled`, `maths` and others) when
  the PDF would read badly as an EPUB.
- A report with each conversion: pages, timings, where each metadata field came from,
  warnings, and the drop ledger of every text left out on purpose.
- `updateEpubMetadata`, which rewrites only the metadata and cover and copies everything else
  byte for byte.
- The `./worker` and `./client` entries (`convertInWorker`) for a module Web Worker, with
  progress and cancelling.
- Optional extractors `./liteparse` and `./edgeparse`; pdf.js stays the default.
- pdf.js data files (CMaps, standard fonts, WebAssembly decoders) ship under `assets/pdfjs/`,
  and Liberation Sans 2.1.5 (SIL OFL 1.1) under `assets/liberation/`, so a browser build draws
  and measures Helvetica text as Node does (W-1297).
- The `pdf-to-epub` command.
- Display equations can be written as MathML read from the PDF's own glyphs, where the reading
  is sure (`mathml: true`, CLI `--mathml`; off by default, other equations keep their pictures)
  (W-1611).
- An accent that TeX raises over a tall letter stays on that letter's line as its combining
  mark, with the letter's scripts after it, instead of splitting the sentence (W-11, W-12).
- A bare page number that is a page's outermost row, a line clear of the text, is taken as a
  page number even where it sits close under the last line on most pages (W-18).
- Digits and dot leaders no longer count against the letter share of the garbled-text
  give-up, so statistics tables and contents pages in good text convert (W-92). Where some
  pages are pictured for a wrong text layer, the rest are still tested over all characters
  (W-450).
- Thai fonts that map each above or below mark twice, or draw glyph pieces as U+FFFD, give
  the mark once and drop the pieces; such pieces are no longer counted as garble (W-157).
  A sara am drawn as a ring mapped to U+FFFD and sara aa, or with its ring mapped as a
  second tone mark, comes back as sara am.
- Screenplays typed to the usual format (a fixed-pitch face, indents for action, dialogue,
  parentheticals and cues) are laid out as scripts instead of code blocks, tables or page
  pictures. Scene headings become headings in the contents, action and dialogue reflow, and
  cues, parentheticals and transitions keep their own lines. Scene numbers, timecodes,
  "(MORE)", "CONTINUED" and the cue repeated after a page break go to the drop ledger, so a
  speech broken by the page reads as one. The title page gives the book's title
  (W-1230 to W-1236).
- Screenplays: the title is the title page's most prominent line, not a draft, date, credit
  or address line, with the episode line after it; a PDF title or running head is cut short of
  draft words and file names. The title page is text (the draft and contact lines small), and
  page 1 is no longer drawn as the cover. Omitted scenes stay out of the contents, scripts
  with no scene headings are found by their cues, and cues typed in mixed case are cues
  (W-1236 to W-1239).
- Screenplays set at one speech indent (sitcom, post-production and other scripts, in a
  proportional face too): found by recurring speakers taking turns, their cues over or before
  the speech, and by scene headings (a bold line naming INT or EXT too). Double-spaced
  speeches read as one paragraph, a side column of timecodes and music cues goes to the margin
  or to small notes, and revision marks ("*") leave the text (W-1240 to W-1243).
- Words in a tightly justified line, whose space characters are drawn a fraction of a point
  wide, no longer run together ("Historikerund", "Representatives,Committee"): a space
  character drawn in the gap between two pieces of a line is a word space however narrow the
  gap (W-156).
- A prefix the book writes with a hyphen and a space mid-line before several of its words
  ("wh- in situ", "wh- de sujeito"), or a suspended compound it writes the same way ("pre- and
  post-war"), keeps its hyphen and the space when a line ends on it, instead of joining the
  next word (W-1220).
- The missing-text check finds text it counted as lost by mistake: text inside pictures on
  pages cut from a spread, running heads and footers cut into words differently, words
  printed without spaces in the PDF's text layer, and letter-spaced titles with kerned pairs.
