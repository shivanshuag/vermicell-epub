# pdf-to-epub rules: rebuilding a PDF as a reflowable EPUB

This is the converter's single rules document. Implement from this text alone.

Rule notes cite the round that added or changed them (WP-xx; see ROUNDS.md at the repository
root) and counts from the open dev sets, large sets of real PDFs from many publishers that are not
in this repository; METHOD.md at the repository root describes it and the sample check. The
public measuring kit is in `bench/`.

Throughout, **the host app** means the library or reading app that calls the converter. It keeps
the original PDF and decides what to show the reader.

---

## Summary for reviewers (one page)

**What this stage does.** It takes what a PDF text extractor gives us for each page (words with
positions and font names, images, page size), plus the PDF's bookmarks, metadata and, if present,
its accessibility tags. It rebuilds the book as flowing text: paragraphs, chapters, headings,
italics, footnotes, pictures, a table of contents and a cover. It then writes an EPUB that
KOReader, Kindle and Kobo can reflow. The host app always keeps the original PDF, so when we are
not confident we stop and say "use the PDF". **A clean refusal is better than a mangled book.**

**How it works, in six passes.** (1) For each page, clean up the characters and group them into
lines. (2) Across the whole book, find what repeats at the top and bottom of pages (running
heads, page numbers) and remove it. (3) For each page, work out the reading order (columns).
(4) Across the whole book, learn the "house style": body font size, line spacing, paragraph
indent. (5) For each page, build paragraphs, spot headings, lists, scene breaks, captions and
footnotes. (6) Across the whole book, join paragraphs that run over page breaks, remove
line-end hyphens, settle heading levels, link footnotes, and write the EPUB.

**Notable decisions.**
- **The author's own structure wins.** If the PDF has accessibility tags, we follow them. If it
  has bookmarks, they define the chapters and the table of contents. Our guesses are used only
  when these are missing or obviously broken.
- **We sort by position.** We do not trust the order in which the PDF drew things, and we detect
  columns.
- **Heading sizes are relative.** A heading is "bigger than this book's body text", not "bigger
  than 15 pt".
- **Paragraph ends use punctuation and spare room.** A line that ends a sentence and could have
  fitted the next word ends the paragraph.
- **Hyphens are removed only at line ends, with evidence.** We never touch "heaven-sent" in the
  middle of a line (that would turn it into "heavensent"). At line ends we check how the word is
  spelled elsewhere in the same book.
- **Footnotes.** We detect small print at the page foot,
  match it to superscript markers, and produce pop-up footnotes.
- **Tables become pictures** of the PDF region in version 1. That is safe on every reader.
- **We give up** on scanned books, garbled text, maths-heavy books, vertical writing and
  magazine-style layouts, and whenever the final quality check fails.

**Book-level extras (S19).** On top of the rebuild, the converter writes full metadata (the
caller's first), finds an ISBN and the language when it has to, makes contents links land on the
heading, keeps the PDF's own links, adds a page list of printed page numbers and cover and contents
landmarks (the book opens at its first page), rejoins drop caps, fixes ligatures and small caps, uses minimal CSS so the
reader's settings win, and returns a conversion report. Metadata can later be changed in place
without reconverting.

**Size.** 113 rules (W-01…W-113), about 120 tunable constants, a fixture list, and 16 open
questions to settle in the side-by-side trial.

---

## 1. Pipeline

### 1.1 Conventions

- **Coordinates:** PDF points, origin top-left, y grows downward. pdf.js gives y upward, so flip
  it with the page height first. Where possible, constants are relative instead:
  - **B**: the book's body font size (W-34);
  - **em**: a multiple of B, or of the local font size where stated;
  - **LP**: line pitch, the baseline-to-baseline distance (W-35);
  - **PP**: paragraph pitch (W-35).
- **Run:** a piece of text on one baseline in one font. It is an extractor item, possibly split
  at wide gaps.
- **Line:** a visual line within one column.
- **Region:** a column or a full-width band of a page.
- **Block:** a paragraph, heading, list item, figure, scene break, note, etc.
- Constant names are in `CAPS` and collected in §3.

### 1.2 Passes and stages

| Pass | Scope | Stage | Consumes → produces |
|---|---|---|---|
| A | per page | S1 Page triage | items, images, page size → page kind (text / image-only / blank), garble stats |
| A | per page | S2 Characters & spaces | items → clean runs with size, font style, flags |
| A | per page | S3 Lines | runs → lines (baseline, box, runs, super/subscript marks) |
| B | book | S4 Book triage & sources | page kinds, struct tree, outline, metadata → mode (tagged / untagged), resolved outline, go / give-up |
| B | book | S5 Page furniture | first/last lines and images of all pages → furniture removed |
| C | per page | S6 Reading order & columns | lines → regions in reading order |
| D | book | S7 Book statistics | ordered lines → B, LP, PP, margins, indent (book-wide, odd/even, page overrides) |
| E | per page | S8 Footnote zones | regions + stats → body lines and note lines |
| E | per page | S9 Paragraphs | body lines → paragraphs with alignment, indent and gap flags |
| E | per page | S10 Block types | paragraphs → heading candidates, list items, scene breaks, captions, code, tables, contents-page flag |
| E | per page | S11 Inline styles | runs → bold / italic / mono / sup / sub spans |
| F | book | S12 Cross-page joins | page block lists → one continuous block stream |
| F | book | S13 Hyphenation | block stream + book lexicon → line-end hyphens resolved |
| F | book | S14 Headings & chapters | heading candidates + outline/tags → levels, chapter starts |
| F | book | S15 Footnote linking | notes + markers → noteref/footnote pairs |
| F | book | S16 Images, cover, front matter | images, page 1, contents page → figures, cover, contents handling |
| F | book | S17 Quality gate | everything → go / give up |
| F | book | S18 EPUB assembly | block stream → chapter XHTML, nav, NCX, page markers, metadata |
| — | book | S19 Book-level extras | caller metadata, PDF links, page labels → OPF metadata, links, page list, landmarks, report |

S19 is grouped by topic, not by time: each S19 rule says which stage it hooks into (for example,
drop caps run in S2 and link annotations are read in S4). Where an earlier rule covers part of a
topic, it points to the S19 rule, and the S19 rule wins on any detail.

The per-page passes can run as a page streams in. Keep only lines and stats, and release raw
items after S3. Book passes B, D and F need all pages, so a 600-page novel holds about 600 small
line lists. That is fine in a worker.

### 1.3 Entry points

- **Raw items (pdf.js):** start at S1.
- **Pre-built lines (LiteParse/EdgeParse):** run W-07…W-09 (character cleanup) on the line
  text. Then start at S4. Line boxes and font names must still be present; if they are not,
  give up (W-93).
- **Pre-built blocks in reading order:** treat the extractor's order and block breaks as
  *hints*, with the same validation as tagged PDFs (W-05). S6 becomes a check rather than a
  rebuild. S9 keeps an extractor break unless a W-43 join signal contradicts it.

---

## 2. Rules by stage

Each rule gives the rule in plain words, the signals and constants it uses, where it comes from
(*Origin*), and why we chose it (*Why*).

### S1 Page triage (per page)

**W-01 Page kind.**
- A page is **image-only** when it has fewer than `MIN_TEXT_CHARS` characters and images cover
  at least `SCAN_IMAGE_AREA` of it.
- It is a **scanned page with OCR** when one image covers at least `SCAN_IMAGE_AREA` and text
  also covers the page body.
- It is **blank** when it has no text and no images.
- Otherwise it is a **text page**.

*Origin:* new.
*Why:* these counts drive the give-up decision (W-91). Single image-only pages inside a text
book (plates, maps) are kept as full-page figures (W-80).

*(Changed in round A.)* A page whose text is drawn (at least half its glyphs painted, not set in
text render mode 3 or 7) is never `scanned-ocr`, however large its picture: an OCR layer over a
scan is invisible, while a born-digital slide, magazine page or poster draws its text over the
picture. The extractor reports the painted and invisible glyph counts (`glyphPaint`); without
them the old test stands. Six born-digital files (slide decks, an agency report, magazines) were
called scans; every true scan sampled had only invisible text.

**W-02 Garble signals.** For each page, count characters that are:
- Unicode replacement (U+FFFD);
- private-use;
- control characters;
- unmapped glyph IDs.

Also count the share of letters among non-space characters. Glyphs that W-108 maps with
confidence are not counted; glyphs it cannot map are. *Origin:* new. *Why:* fonts with no Unicode mapping produce nonsense text that looks valid to every
later stage, and it is the most common silent failure.

*(Changed in language round.)* Combining marks (`\p{M}`) count as letters. Devanagari vowel
signs and viramas are marks, so a Hindi page otherwise had a third of its characters counted as
non-letters and gave up as garbled.

**W-03 Maths and vertical-writing signals.** For each page, count:
- characters in fonts whose names look like maths fonts (CMMI, CMSY, CMEX, MSAM, MSBM, Symbol,
  STIX…Math, Cambria Math, "Math");
- characters in the Unicode maths-operator and maths-alphanumeric blocks;
- runs whose writing direction is not horizontal.

*Origin:* new. *Why:* feeds W-92. Maths does not reflow sensibly.

*(Changed in WP-GP, W-1881.)* **The system's symbol fonts are no maths fonts.** The name of a font an
operating system falls back on for a sign the text's font lacks (Segoe UI Symbol, Apple Symbols,
Noto Sans Symbols) holds "Symbol" but says nothing of maths, here, in the word styles (W-56) and in
W-114's displays. In W-114 a run of signs alone in such a font ("①")
still counts: a formula or a code line with a callout keeps its picture. *Why:* an audit report set the cells of its tables in one of them, which has an
alphabet too, and was given up as heavy with maths. *Could go wrong:* a formula typed in such a font
is known by its signs alone.

*(Changed in language round.)* pdf.js reports upright CJK glyphs set in vertical columns as
horizontal items, one glyph each. A chain of at least `VERTICAL_CHAIN_MIN` single CJK glyphs at
the same x (within 0.15 × size), each `0.5`…`VERTICAL_STEP_MAX` × size below the one before,
counts as vertical text. S1 also records, for W-121, the page's **zero-width letters** (a letter
item whose advance width is under 0.05 × its size) and its **script signals**, taken from the
built line text: Devanagari characters, Devanagari vowel signs or viramas that do not follow a
consonant (skipping a nukta), Latin letters and words, and **odd Latin words** (an upper-case
letter after a lower-case one inside a word, symbols between letters, or a letter, `,` or `.`,
then two letters: "dk,dkM", "Hkh").

### S2 Characters and spaces (per page, raw-item entry only)

**W-04 Geometry normalisation.** Flip y. Take the run's size from the scale of its transform.
Compute the baseline and box. A run rotated more than `ROTATION_TOL` from horizontal is set
aside as *rotated text*; it never joins body lines. Rotated text is usually spine text, margin
stamps or a rotated table. *Why:* rotated margin text is a
common source of junk lines.

*(Changed in WP-G; extractor.)* **A page drawn sideways is read turned back.** When more of a
page's characters sit at one quarter or half turn (within `ROTATION_TOL`) than at all other
angles together, the extractor reads the page turned by that much: text, pictures, paths, links
and renders all use the turned page, so its text is upright and joins lines like any other
page's. A sideways margin stamp or axis label never turns a page (it is never the majority).
*Why:* landscape tables set sideways on a portrait page, and whole books drawn turned, counted
as vertical writing (W-03, W-92) and gave up; their text was ordinary horizontal writing.

**W-1600 Sideways archive stamps go to the ledger.** *(New in WP-EO; S19 records W-04's
rotated text.)* A quarter-turned run wholly to the side of the upright text, outside the floats,
is an archive stamp when its whole text is a source prefix, a versioned archive identifier,
an optional subject in brackets and a date. Record the run and its page as an edge drop
(W-150). Leave the EPUB unchanged. A rotated axis label or body line must not explain missing
words, so require both the margin position and the complete stamp.

**W-1775 Photo credits printed up the side.** *(New in WP-GC; S16 `placePhotoCredits`, after the
pictures are placed; changes W-04.)* Magazines, reports and flyers print a picture's credit turned
a quarter, on the picture or up the page's edge, and W-04 left it out. Turned text that opens as a
credit does (a word for a picture and a colon or "by", or ©), with the lines set right after it
(`CREDIT_STEP_EM`), is written under the smallest picture it is drawn on, or the nearest it stands
beside (`CREDIT_REACH_EM`), else under the page's last picture: one credit up the edge names the
photographers of the whole page. A credit inside a drawn region (W-114) already shows there. One on
a page with no picture, or with no name in it, goes to the ledger (W-150). *Why:* the names were
missing from the book and from the ledger. *Could go wrong:* a page's one credit reads under a
picture that is not the only one it is for.

*(Changed in WP-GM by W-1852.)* More lines are known as credits, and one with no picture to go
under is written in the book, not only in the ledger.

**W-1850 A table printed sideways beside upright text.** *(New in WP-GM; S2 `sidewaysPages`, S16
`s16-sideways.ts`; changes W-04.)* W-04 turns a page only when most of its text is sideways, so a
sideways table in one column of an upright page was left out, with no warning. The text at each
quarter turn is now read a second time as a page of its own, turned upright with the page's
pictures and paths, and the float rules (W-114) look for tables there. One is kept when it has a
caption or a grid and no upright text stands in it; the lines beside or under it within
`NOTE_REACH_EM` are its notes. It is a table of cells only when the cells, notes and caption hold
exactly the signs of the sideways runs printed there (`gridComplete`) and no row is cut inside a
cell (`rowsCut`: a row with an empty cell whose text goes on from the cell above). Otherwise it is
one upright picture of the whole table, with its caption as text; a table's caption with
`TABLE_MIN_LINES` lines or more under it and no rules found is drawn too. It is written after the
text it stands in, never inside a sentence (`afterSentence`). *Why:* whole tables of results were
missing. *Could go wrong:* a table with neither caption nor grid is not found; its text goes to
the ledger (W-1853).

**W-1851 A figure whose caption is printed sideways is turned with it.** *(New in WP-GM; S16
`s16-sideways.ts`, with W-1850.)* The caption decides: axis titles and labels alone never turn a
figure, and text inside an upright figure stays its label. A sideways caption with no sideways
figure is text. *Why:* the caption was lost and the figure stood on its side.

**W-2061 A paragraph set the other way than most of its page.** *(New in WP-HN; S16
`s16-sideways.ts` `turnedProse`, `placeSideways`; changes W-1853.)* W-04 reads a page turned when
most of its text lies sideways; the upright paragraph above a long sideways table was then the
sideways text, and went to the ledger. Lines at a quarter turn that no table, figure or caption
took are a paragraph when there are at least `PROSE_MIN_LINES`, set close (`PROSE_PITCH_EM`) in one
size not much smaller than the book's text (`PROSE_MIN_SIZE`), each but the last filling
`PROSE_FILL` of the widest, mostly letters, and with a whole sentence among them (`holdsSentence`:
`SENTENCE_LETTERS` before a full stop, a Chinese, Japanese or Korean sign counting for
`LETTERS_PER_SIGN`), which chart labels and table cells set in lines lack. It goes before the page's text when it stands above
all of it on the page as printed, after it when below, else beside it as a sideways table does; when
the text before breaks off and it goes on in small letters, they are one paragraph. *Why:* seven
lines that closed a section were missing. *Could go wrong:* a long stamp in the text's size, up a
page's edge, is read as text; running heads, tabs and licence lines have fewer lines or small type.

**W-1852 Credits known by their shape, and credits with no picture.** *(New in WP-GM; S16
`placePhotoCredits`; changes W-1775.)* Words for a picture differ by language, so a line is a credit
by its place and shape too: turned a quarter, smaller than the text (`CREDIT_SMALL`), at the edge
of a picture at least `CREDIT_PICTURE_EM` of its sizes both ways or in the outer
`CREDIT_PAGE_EDGE` of the page, a few words, a colon and a name, with no address, year or
number. A line printed on `CREDIT_REPEATS` pages, whole or run by run, is a running line, and so is
one that reads as a heading or a running head of the book does (a chapter's title up the side of a
wide page, "Words: more words"). A credit whose picture is not
in the book (a background, a cover) becomes a paragraph after the page's text, never inside a
sentence; one up the page's edge that opens with © is a licence line and stays in the ledger.
*Why:* photographers' names were in the ledger only, or nowhere. *Could go wrong:* a sideways
"word: name" that is no credit is read as one; it is a short line and nothing is lost.

**W-2025 Text that stops at the end of a full line goes on.** *(New in WP-HF; S16
`s16-sideways.ts` `afterSentence`, with W-1850 and W-1852.)* A credit with no picture in the book,
and a sideways table, are written after the sentence they stand in. The sentence counted as
unfinished only when the next text opened with a small letter. Running text of two lines or more
that stops with no full stop at the end of a full line (within 2 em of its column's edge) now
counts as unfinished whatever comes next: a heading, the caption of a picture across the page, or
a noun with a capital. The place is then after the first paragraph that ends its sentence, on that
page or the next, which is as a rule the caption of the facing picture; with none, before the
text and its heading. *Origin:* new. *Why:* in magazines the credit up the edge of a page stood
between the two halves of a sentence that runs on past a full-page picture.

**W-2029 A letter-spaced credit is read in words.** *(New in WP-HF; S16 `joinPieces`, with W-1775.)*
A turned line drawn in short pieces with small, even gaps between them, and wider ones too, is
letter-spaced: only the wider gaps part words. *Origin:* new. *Why:* small capitals set wide came
out as "Gr AF i K : GU i D o". A font that calls some of its capitals small letters still gives
mixed case; the letters are the file's own. *Could go wrong:* a space the file draws inside a
piece stays.

**W-1853 Turned text left out is named in the ledger.** *(New in WP-GM; S19 `turnedTextDrops`;
changes W-04, W-1600.)* Each turned run that no rule wrote, no picture shows and W-1600 did not
name is a drop (W-150), the runs of one line together: `sideways-text` at a quarter turn (running
heads, licence lines, tabs), `turned-text` at any other angle (stamps, watermarks). A table of
cells is no picture. The EPUB does not change. *Why:* W-04 left text out without a word.

**W-05 Tagged-content hooks.** When pdf.js marked-content markers are available:
- content inside an **Artifact** marker is flagged as furniture;
- every other run is linked to its struct-tree leaf.

*Origin:* new. *Why:* tagged PDFs say
outright which text is page furniture.

*(Changed in WP-J.)* Not an Artifact line set as the body's prose: at the book's body size
(within `SAME_SIZE_TOL`), printed on no other page (text normalised as in W-19), and either
longer than `RUNNING_HEAD_MAX_WORDS` words or in a stack of more than `FURNITURE_SCAN_LINES`
such lines, each within (1 + `LINE_STEP_TOL`) × the book's line pitch of the next and
overlapping it across the page. W-17…W-22 still test those lines. *Why:* producers mark body
text as Artifact too: a government newsletter whose continued pages are all Artifact lost 29 % of
its words, and a housing guidance manual's boxed examples were dropped. Furniture is
short, apart in size, or repeats; no new limit.

*(Changed in WP-K.)* Not an Artifact block in another size either: lines that are not at the
body size but are at least `ARTIFACT_KEEP_MIN_SIZE` (0.8) of it, printed on no other page,
inside the page's middle (not the outer `ARTIFACT_EDGE_SHARE`, 10 %, at the top or bottom,
where letterheads and running heads sit), in a stack of more than `FURNITURE_SCAN_LINES` such
lines within their own line pitch (the book's pitch scaled to their size). Their length alone
no longer keeps them: a long line in another size is still a stamp or a banner. *Why:* the drop
ledger (W-150) showed a report's boxed summary in larger type, a list of short points marked
Artifact, removed whole. When in doubt, keep: a stray Artifact line costs less than a lost
paragraph.

*(Changed in WP-K, ledger audit pass.)* Display type (at least `DISPLAY_TYPE_RATIO` × B,
printed on no other page) is kept on any page, not only page 1, when it holds two letters or
more and sits inside the page's middle (not the outer `ARTIFACT_EDGE_SHARE`). *Why:* a report
set its section headings ("List of figures", "Scope of survey") as Artifact with their
decoration, and lost them; a chart's big figures (numbers only) stay with the chart. No new
limit.
Also kept: page 1's display type (at least `DISPLAY_TYPE_RATIO` × B) printed on no other page,
Artifact or not. A cover set wholly as Artifact lost its title and subtitle.

*(Changed in WP-K2.)* An Artifact statement in the page's middle comes back as text when no
float takes it. A stack of Artifact lines (stacked as above, by size) is flagged in S5 when its
lines are at least `ARTIFACT_KEEP_MIN_SIZE` × B and under `DISPLAY_TYPE_RATIO` × B, are printed
on no other page, lie inside the page's middle (half the edge share at the ends, one line fully
inside the outer `ARTIFACT_EDGE_SHARE`), and read as a sentence (`sentenceLike`): at least
`ARTIFACT_SENTENCE_MIN_WORDS` (4) words, most cased words starting lower case, and a full stop
at the end, or `ARTIFACT_SENTENCE_LONG_WORDS` (7) words or more in a cased script. S5 still
makes these lines furniture, so that S16 finds the charts and tables they sit in as before;
after S16, a flagged line no float holds is body text again. Labels ("Share of women", "per
cent"), repeated lines and lines at the page's edges stay furniture. *Why:* an infographic
page of a report set its statements ("The gap has closed by only … percentage points") as
Artifact and lost them; keeping them in S5 made S16 read the page as a table of text and drop
its two charts.

**W-06 Duplicate and overprint removal.** A run is a duplicate when another run on the page has
the same text and its origin is within `OVERPRINT_TOL` × size in both x and y. Drop the later run
and mark the earlier one **fake bold**. Do the same for a single trailing character that repeats
the previous run's last character at an overlapping position. Use a spatial grid so this stays
cheap. *Why:* PDFs re-draw both whole lines and single characters to fake bold or shadow
text; we need to catch both. The fake-bold flag
feeds W-59.

*(Changed in WP-CK.)* A run of two characters or more also matches a copy of the same size up to
`SHADOW_TOL` × size away (a drop shadow, W-1253), and part of a run drawn again over it goes too
(W-1254). Both go to the drop ledger with the other overprints.

**W-07 Character cleanup.**
- Expand presentation-form ligatures (ﬁ, ﬂ, ﬀ, ﬃ, ﬄ, ﬅ, ﬆ, and the compatibility block) into
  letters.
- Fold tabs and exotic spaces (including NBSP) into a plain space.
- Delete control characters.
- Attach combining marks to the preceding letter, then normalise to NFC.
- Keep a **soft hyphen** (U+00AD) only when it is the last character of a run that ends a line,
  and delete it everywhere else.
- *(Changed after KOReader review.)* When closing up a letter-spaced word (W-09) yields a chapter
  word glued to a Roman numeral ("S E C T I O N I I I" → "SECTIONIII"), split the numeral off
  again: "SECTION III". Chapter words: CHAPTER, PART, BOOK, VOLUME, SECTION, ACT, CANTO.

*(Changed in WP-FQ.)* A left-to-right item of single spaced letters can start and end
inside words where the font changes twice. Preserve its word spaces if each end touches a
letter in another font, at the same angle, baseline and size (within the font-change space
threshold). The item boundaries alone give no evidence of a letter-spaced heading.

Ligatures and unmapped glyphs are covered in full by W-108. *Why:* this is standard. Keeping line-final soft hyphens gives W-50 a certain "this
was a break, not a hyphen" signal.

*(Changed in language round.)* CJK compatibility characters become the ideographs or
punctuation they stand for: Kangxi radicals (U+2F00–2FD5), CJK compatibility ideographs
(U+F900–FAFF), vertical forms (U+FE10–FE19) and CJK compatibility forms (U+FE30–FE4F) by NFKC
(an ASCII result becomes its full-width form, so "︰" stays full-width), and the CJK Radicals
Supplement (U+2E80–2EF3) by a fixed table of the radicals that share a glyph with an ideograph
("⻑" → "長", "⺠" → "民"; NFKC maps only two of them). *Why:* fonts that share one glyph between a
radical and an ideograph often map it to the radical, and readers' search and dictionaries then
fail (zh-wikisource had 12 % of its characters as radicals).

**W-08 Space insertion between runs.** Between two runs on the same baseline with no space at
the boundary, measure the gap in units of the smaller font size:
- less than `SPACE_MIN_EM`: no space;
- from that up to `TAB_GAP_EM`: one space;
- `TAB_GAP_EM` or more: split into separate runs and mark a **tab gap**.

Insert spaces only between characters of spaced scripts (Latin, Greek, Cyrillic, Hebrew,
Arabic and general punctuation), never between CJK, Thai or similar characters.
We do not use an average-character-width measure, which breaks on narrow strings. *Why:*
em-relative thresholds behave consistently across fonts. pdf.js
already inserts many spaces, so this rule only fills gaps.

*(Changed in X4 round.)* At a change of font between two letters the space threshold is
`SPACE_MIN_EM_FONT_CHANGE` (0.1 em): a word set in another font starts a new word even when the
gap is tight. *Why:* "fr" in italic maths then "can" in roman read "frcan" (a journal paper).

*(Changed in language round.)* "Never between CJK" also covers spaces that the PDF itself
draws: a gap filled by a space character between two unspaced-script characters or CJK
punctuation is no space, and spaces between two such characters in the cleaned text are
removed. *Why:* letter-spaced CJK lines draw real spaces between the characters, and a space
inside a Chinese sentence is a visible error. The unspaced scripts are Han, Hiragana, Katakana,
Thai, Lao, Khmer, Myanmar and Tibetan; CJK punctuation is U+3000–303F, U+FF00–FF60,
U+FE30–FE4F, "・" and "…".

*(Changed in WP-H round.)* **Sentence gaps.** After a run that ends a sentence (two lower-case
letters, then `.`, `!` or `?`, then any closing quotes or brackets) and before a run that starts
one (an optional opening quote or bracket, a capital, a lower-case letter), a gap of at least
`SENTENCE_SPACE_MIN_EM` (0.02 em) is a space. *Why:* some producers (agency newsletters set in
Word) move the pen for the space after a full stop and draw no space glyph; the gap is only
0.03–0.10 em, so "year.The" was printed in 6 dev files (58 joins). A word joined with no space
in the PDF ("requests.HTTPError" in code) has a gap of exactly 0, and width rounding stays under
0.01 em.

*(Changed in WP-M.)* A sentence end also counts when a closing bracket after a letter or digit,
or a digit, comes before the stop: "[1].The", "(LEO).This", "Table 1.The", "SPD-3.Available"
became "[1]. The" and so on. *Why:* the WP-H test asked for two lower-case letters before the
stop, so the same pen-moved sentence space stayed lost after citations and numbered labels
(a government newsletter had 6). A zero gap still joins, and a digit is followed by a capital and a
lower-case letter, so decimals and codes are untouched.

*(Changed in WP-BO.)* **The gap after stacked scripts.** When the run before the gap is one of a
stack (runs over the same x on baselines further apart than `SUPSUB_MIN_SHIFT_EM` × the next
run's size: a subscript and a superscript set over one symbol), the gap is measured from the
far edge of the whole stack, looking back up to `STACK_DEPTH` runs. *Why:* the two scripts come
in x order, so the shorter one is often last, and the gap from its end to the next run read as a
word space: "b_r^Q (x)", "[c_1^⊤ , c_2^⊤ , …]". About 700 such spaces in 70 maths-heavy dev, wide
and scoreboard files.

**W-09 Letter-spaced words.** In a run of three or more single letters separated by single
synthetic spaces whose gaps are uniform within `LETTERSPACE_UNIFORMITY`, remove those spaces.
Keep larger gaps as word breaks: "C H A P T E R   O N E" becomes "CHAPTER ONE".
*(Changed after KOReader review.)* A Roman numeral is often too short for the three-letter test
("C H A P T E R" and "I I" arrive as separate items). When a line ends in two or more spaced
capital Roman letters that form a valid numeral, right after an all-capitals word, close them
up too: "CHAPTER I I" → "CHAPTER II". *Origin:* new. *Why:* letter-spaced chapter titles are
common in fiction and otherwise defeat heading patterns and the nav.
*(Changed in WP-M.)* S14 closes up what S2 left: a line of three or more pieces is letter-spaced
when, its spaces taken out, it spells a chapter word and a number ("CH AP TE R XII", kerned pairs
left together) or a front or back matter word, or when every piece is one letter. Before, 70 % of
the pieces had to be at most 2 characters, a value only one book needed.

**W-10 Drop caps.** A drop cap is a run of at most `DROPCAP_MAX_LETTERS` letters, at least
`DROPCAP_MIN_RATIO` × B and at least that ratio × the size of the text to its right, whose top
aligns with a line within one LP and which overlaps `DROPCAP_MIN_LINES`…`DROPCAP_MAX_LINES`
following lines vertically. Glue it to the start of the first of those lines. W-107 gives the
full detection and joining rules (spaces, small caps, quotes, effects on later stages). Record a
`dropcap` hint; S18 marks the letter with a class (W-107).
*Why:* left alone, the big letter becomes its own paragraph or heading ("T" / "he morning…").

**W-116 Spacing accents.** *(New in paper round.)* TeX without a Unicode font map draws an
accented letter as two glyphs: a spacing accent (¨ ´ ` ˆ ˜ ¯ ˘ ˙ ˚ ˝ ˇ, and ¸ ˛ after the letter)
and the base letter, so the text reads "Schr¨odinger". In runs of non-maths fonts, compose the
accent with its letter when Unicode has a precomposed character ("Schrödinger", "école", "Erdős");
a dotless ı under an accent becomes i. A grave accent composes only between letters (it is also
an opening quote). An accent drawn as its own item at the position of the next item is carried
onto that item. Anything else is left as printed. *Origin:* new. *Why:* papers set in Computer
Modern otherwise misspell every accented name.

*(Changed in WP-BO.)* An accent carried onto the next item whose letter has no precomposed form
("˜" over "Q", "¯" over "p", "ˆ" over "θ") gives that letter the combining mark ("Q̃", "p̄", "θ̂"),
as W-12 does for an accent S3 finds over its symbol. Only when the middle of the accent's box
lies over the letter's box, and never for a cedilla, an ogonek or a grave accent. *Why:* TeX
draws \bar, \hat, \tilde and \dot from the text font, so the accent was carried to its letter
and then left in front of it ("¯pp", "ˆθ", "˜G"): about 2,700 such accents in 70 maths-heavy dev,
wide and scoreboard files. A sign that only comes before a letter (a times sign a font maps to
"ˆ") stays as it is.

**W-119 Actual text.** *(New in language round; extractor, before S1.)* Chromium, Skia and
Typst wrap a shaped glyph cluster in `/Span <</ActualText (…)>> BDC … EMC` when its glyphs do
not map to the text. pdf.js reports the span but not its ActualText, so read the content streams
ourselves (a minimal PDF parser: objects, streams with Flate, the page's /Contents, Form
XObjects not followed) and list each page's BDC ActualText strings in drawing order.

Use them only on a page that shows a symptom: a glyph item with a control character, U+FFFD,
private-use, an Arabic presentation form, a CJK radical (U+2E80–2FDF) or a zero-width letter
inside a span. Then, only when the page's count of property-list marked-content starts equals
the list length:
- the glyphs of each span with ActualText become one item, whose text is the ActualText (control
  characters removed), whose box covers the glyphs, whose transform is the widest glyph's, and
  whose direction is right-to-left when the text has right-to-left letters; a span with no glyphs
  or rotated glyphs is left as it is;
- **repeated clusters:** Typst gives each glyph of a cluster the cluster's whole ActualText. A
  span with the same text as the one before it, overlapping it by more than half the narrower
  width, or with one of the two zero-width and touching (within 0.05 × size), is the same
  cluster: widen the first and drop the repeat. *(Changed in X4 round.)* So is a zero-width
  span inside the previous span's extent whose text is a proper ending of that span's text
  ("ड़े" after "बड़े"): Typst repeats the cluster's tail for its last glyph. In both zero-width
  cases the copy may start up to 0.25 × size past the previous span's right edge, where the
  cluster's last mark is drawn (the nukta of "ढे़").
  *(Changed in X4 round, second pass.)* The zero-width copy's baseline may sit up to
  `MARK_SHIFT` (0.3) × size from its base's: a mark is often moved onto its base (the "ू" under
  "ड़", which read "पड़ूँड़ूँड़ूँ"). And a copy can lead the next span instead: a span starting inside the
  previous one, in its font and on its baseline, whose text starts with the whole of the previous
  span's text (at most 4 characters with a mark) loses that prefix and starts at the previous
  span's right edge ("ईं" then "ईं। हल्" read "गईंईं").

*Origin:* new. *Why:* Devanagari conjuncts and reordered vowel signs, and CJK characters drawn
with a radical's glyph, come out wrong from the glyph map; ActualText is the author's text.

*(Changed in WP-FQ.)* Also check ActualText for an empty marked span immediately after
a visible hyphen following a letter. Some writers put a blank in that span which pdf.js
reports as the first character of the next word. Remove one leading space before a letter
only when the span maps to U+00AD and the two upright left-to-right items touch within
0.01 em on the same baseline in the same font and size. Keep the printed hyphen.

**W-1720 Misencoded mathematical symbols.** *(New in WP-FQ, extractor.)* For a simple
Type 1 subset with at most twelve positive widths, inspect the outline already loaded by
pdf.js for a single-character item in its own font. Require the original slot to equal
the extracted character code throughout the page, with no custom glyph name for it.
Skip missing or ambiguous outlines. Use two independent checks.

- A colon between touching digits of the same font on the same baseline reads as a
  decimal point only when its outline is one small, roughly round contour at the
  baseline. A second dot preserves a colon in times and ratios.
- A lowercase d immediately followed by a smaller, lowered alphanumeric index reads
  as delta only when the outline has a lower bowl and counter with a hook bending
  left over the bowl and curling down to its right. An upright or sloping stem stays d.

*Why:* The text layer may preserve a math font's Latin slot assignments even when the
printed symbols differ. Nearby numbers or a subscript alone cannot establish the reading.

**W-1730 Formulas read from their glyphs.** *(New in WP-GA; extractor and `src/math/`.)* On a
page with maths (W-03's fonts or signs, or a radical sign) that also draws a thin level rule
(a path at most `MATH_RULE_MAX_PT` thick: a fraction bar, a root's top, an overline), the
pdf.js extractor walks the operator list it already read for the page and keeps each glyph's
own box, font and, for TeX's extension font, its glyph name. Other pages do no extra work. A
reader (`equation-layout.ts`) builds a tree from the glyphs and rules in a region (fractions,
roots, accents, scripts, limits, stacked rows and aligned lines) and notes each doubt (a
script as large as its base, a script with no base, an accent it cannot place, more than one
line). The text writer (`equation-text.ts`) writes the tree as plain text the way S3 does
(`a/b` with bracketed terms, Unicode or marked scripts, `√x`, `³√y`, combining accents on one
letter), never MathML. A self-check reads the text back into the reader's canonical form; a
difference is a doubt. Stacked rows (a binomial, a matrix), aligned lines, wide accents and
under-limits have no plain form and are doubts. The glyphs are dropped after S3.
*Origin:* the technique of a draft pull request that wrote MathML; MathML itself was dropped
(e-readers do not show it). *Why:* the text runs lose the vertical layout that fractions and
roots carry; the glyphs and rules keep it. *Could go wrong:* a layout the reader was not
measured on (non-TeX fonts) reads with doubts, which leaves the runs' text as it was (W-1731).

**W-1731 An inline fraction checked against its glyphs.** *(New in WP-GA; S3, W-1303.)* Each
fraction S3 builds from stacked terms (W-1303) is read a second time from the glyphs and
rules in its box (the terms' ink and the bar, which may reach past the terms), padded by
`FORMULA_PAD_EM` of its size (W-1730). Glyph accounting
first: the letters, digits, main operators and radical signs drawn there must be those of the
runs' text, or there is no verdict (the box caught a neighbour's glyphs or missed one of its
own). With the same glyphs, when the two readings agree in canonical form the runs' text
stays; when the glyph reading has no doubt, keeps every letter and digit of the runs' text as
written (`lettersOf`: it may move, group and script them and join an accent to its letter,
but a "𝔗" the runs read from its font's name is not to become the glyph's "T") and differs, it
replaces the runs' text (as the
run's reading, `mathReading`, so the runs' own text still feeds the other rules); when the
glyph reading doubts, the runs' text stays. So does it where the glyph reading only sets a
script on a script ("∑ₖⁿᶜ" read as a sum to n with c lowered on it) and the runs already hold
every letter on or off the line as drawn: the depth would come out as markup nested in the
formula's plain text, which adds less than it costs. In the region, a radical sign counts by its middle
below its baseline as well (TeX's hang there), and a rule only when it lies wholly inside (a
longer rule belongs to a larger formula). Both readings are compared as trees: the runs'
text is read back by the plain-text writer's own rules, so an unbracketed fraction term is
what W-1342 leaves unbracketed (one symbol, a number, or letters with scripts only at their
end), and a space ends it; a prime or star reads the same raised, lowered or level (W-1346 writes them level). A fraction set in a script (an exponent) is read against the size
of its line: its own scripts stay at the smallest size, as big as the letters they are set on,
which the reader doubts only on a base bigger than `INLINE_SCRIPT_FLOOR` of the line's size.
*Why:* the runs placed an accent as a spacing mark
before its letter ("1/(μ_d(˜t∗+K))" for "1/(μ_d(t̃∗+K))"). *Could go wrong:* a reading
without doubts that is still wrong; each change is listed by the round that makes it. No
formula is drawn as a picture yet: where the counts differ, the box, not the text, was most
often wrong.

**W-1793 A maths glyph read from its outline.** *(New in WP-GD, extractor, `math-fonts.ts`.)*
A glyph whose font gives no text for it (a control code or U+FFFD), or gives one of the
Latin-1 signs broken maths fonts are known to give ("¼", "½", "¾", "ð", "Ð", "Þ", "þ"), is read
from its outline, which pdf.js already holds for drawing: two level bars of the same span read
"=", one level bar "−", one upright bar at least `STEM_MIN_EM` tall "|" (a comma's tail is
shorter), a level bar crossed by an upright one (or one
contour shaped so) "+", a small round dot above the baseline "·", a narrow wedge leaning right
"′", a tall curved contour bulging one way "(" or ")" and a tall straight one with two hooks
"[" or "]". A letter, digit or punctuation mark the font names is read only to check it: when
its outline cannot be that character (too few contours for "B", "8" or "="), it is changed only
if the outline reads a sign or the font's layout (W-1794) gives one; otherwise it keeps its
text. Only fonts with such a glyph on the page are read, and Type 3 and vertical fonts are
left alone. *Origin:* new. *Why:* papers set in TeX's maths fonts embedded without a usable
encoding came out with "¼" for "=", "ð" and "Þ" for parentheses, "þ" for "+" and control codes
for the minus sign; text and the alternative text of formula pictures lost their signs.
*Could go wrong:* an outline that only looks like a sign (a font's own dash for a hyphen): the
rule reads only glyphs whose text is missing or known wrong, and "¼" or "þ" whose outline does
draw that letter stays. An alef is an upright bar and a stretched joint a level one, so a font
that writes a letter of a shaped script (Hebrew, Arabic, Indic, Thai) on the page is left to
W-1740; a font read here is not read by W-1740, unless its own tables read such a letter in it,
and then nothing read here stays (WP-GB).

*(Changed in WP-GJ)* A twelve-cornered straight contour whose arms run on the diagonals (a plus
turned an eighth of a turn) reads "×", and the plus of a "±" in two parts may be up to
`PM_PLUS_WIDE` times as wide as tall, its stem shorter than its bar (the bar under it is the
further evidence).

**W-1861 A font that masks its glyphs under one letter.** *(New in WP-GJ, extractor,
`math-fonts.ts` `readMasked`.)* Some fonts give one letter for many different glyphs: every
glyph of "M ± SD = 63.4 ± 4.6" has the text "M", so the book printed "MMMMMMM M MMMMMMMM" and
the measured values were gone. A letter (Latin, Greek or mathematical, never a shaped
script's) is a mask when at least `MASK_MIN_CODES` codes of one font share it on the page, or
one glyph gives it twice or more (not an ASCII ligature). The font is proven to mask only when
the outline of one glyph under a mask is a sign no letter draws ("=", "±", "+", "×"). Then
every glyph under a mask reads as the sign its outline draws (W-1793), or is marked unread, so
its formula is shown as a picture (W-1782). *Origin:* new. *Why:* the text is false and looks
like text; a picture keeps the values. *Could go wrong:* the true letter among the masked
glyphs becomes part of a picture too, which loses nothing. Swash letters, small capitals,
copies for bold and positional forms share a letter but draw no sign, so they keep their text.
*(Changed W-1782)* A run that holds spaces but no word (no two letters in a row), such as a
masked formula set with spaces, is drawn whole like a run without spaces, and a stretch with no
word is drawn even when it is longer than `PICTURE_MAX_CHARS` (that limit keeps prose out of
pictures, and such a stretch holds none). *(Changed W-92)* On a line with two prose words or
more beside its inline pictures, each picture counts as one maths sign (`mathChars`), whatever
its alternative text holds: the sentence "older adults (M ± SD = 63.4 ± 4.6 y; 26 women)" was
taken for a display, and its words drawn into an equation picture. A row of pictures and signs
alone still counts their alternative text, so a display made of unread glyphs stays one.
*(Changed W-705)* A lone U+FFFD beside a relation or operator sign ("scales � = �� to 1000",
where the page ran out of inline pictures, W-1783) is a formula's sign, not a dingbat: its
block keeps it, so the formula is not left out unmarked. *(Changed W-1782)* An inline picture
reaches no further than the baselines of the lines over and under it: a masked font's box is
several lines tall, and the picture held the next line's words and painted them out over its
own glyphs ("M ± S  = 63.4"). Those lines' runs are painted out of it only over their text's
reach (`ASCENT_EM` over and `DESCENT_EM` under their baselines, `OVERHANG_EM` past their sides:
the hook of an "f" past its run), not over their fonts' boxes, so a tall sign of its own
("[", "∑", a hat) keeps its ink. The drawing is then cut to the rows its ink covers, with
`INK_EDGE_EM` of paper, and its depth under the baseline is measured on that cut: a box several
lines tall pushed the next line down. A box over `TALL_BOX_EM` tall is held to the reach of a
line's signs (`SIGN_UP_EM` over and `SIGN_DOWN_EM` under its baseline) before that: over a
figure's caption the chart's label ("Nominal ηs"), which is no line of text, was drawn into the
picture. A band of rows at most `RULE_MAX_EM` thick that is ink across the picture and runs on
`RULE_PAST_EM` past both its sides is a rule of the page and is painted out: a table's row rule
over "k = 0.11–0.26" in its cell; a fraction bar, an overline or "=" ends with its signs, and a
tint under the whole picture is thicker. *(Changed W-1355)* In an inline picture every level
stroke thinner than `INLINE_STROKE_PX` pixels (dark, with a pixel that is not dark over it) is
drawn that thick, copied onto the pixels under it that are not dark: a reader shows such a
picture at about a third of its size, picking rows, and the top bar of "[" (one dark pixel with
a grey edge under it, which W-1355 leaves) was lost, so "[j, j + s − 1]" read as a floor sign.
*How it could go wrong:* a letter's level hairlines get heavier; a speck of another line's ink
past `OVERHANG_EM` stays and makes the picture taller.

**W-1862 Signs at the codes of letters and digits.** *(New in WP-GJ, extractor,
`signAtLetter`, `readLetterFont`.)* Symbol fonts of many publishers draw signs at the codes of
letters and digits: "3" for "×", "6" for "±", "0" for "′", "o" or "," for "<", so print reads
"1.25 × 10⁶" and the book "1.25 3 10⁶". In a font that draws no word on the page (no run of
`WORD_MIN_LETTERS` letters in one text operation), a glyph whose text is an ASCII letter, digit,
comma or full stop reads as the sign its outline draws when that sign is one none of them draws
("=", "±", "+", "×", and "<" or ">": one straight chevron at least `ANGLE_MIN_EM` wide and tall
with at most `ANGLE_MAX_POINTS` corners, its point at mid-height and no edge running down its
open side), and a glyph at a digit's code whose outline is a prime standing at least
`PRIME_FOOT_EM` clear of the baseline (digits stand on it) reads "′". "x" and "X" are never
read as "×". *Origin:* new. *Why:* the sign is in the outline; the text is the font's code.
*Could go wrong:* a sans "x" has the shape of "×" (excluded by its text); a text font set one
glyph per operation is read too, but none of its letters draws those shapes ("k" has a stem
down the side a chevron leaves open).

**W-1863 Greek letters at Latin codes.** *(New in WP-GJ, extractor, `readLetterFont`.)* Symbol
fonts draw Greek letters at Latin codes: "m" or "l" for "µ", "b" for "β", "d" for "δ", so a
dose of 7.1 µg read "7.1 mg", a thousand times too much. In a font that draws no word on the
page, a lower-case letter that never reaches under the baseline ("m", "l", "b"; "f", which
descends in italics, is no evidence) whose outline does proves the font Greek. Two published
layouts are tried: the Symbol font's (PDF Reference, Appendix D, "Symbol Set and Encoding")
and alphabet order (α at "a", ω at "x"). A layout fits when it puts at every letter code of the
font on the page a Greek letter that reaches under the baseline exactly when the glyph's
outline does. Only the glyphs that prove it are read, by the fitting layouts where they agree
("m" is "µ" in both); the font's other letters are marked unread (W-1782) and drawn, since an
outline above the baseline does not say which Greek letter it is (a font may put "ω" at "u"),
and so is a witness drawn only in level and upright strokes, a floor or a bracket ("⌊" at "b"
in TeX's maths symbol font), which no Greek letter is. A letter that a maths alphabet font
draws in its own shape (W-1424: EUFM's fraktur "𝔥", CMSY's script capitals) is never read so.
Where no layout fits, the letters keep their text, and so do they in a font with a glyph whose
outline spans more than `LETTER_SPAN_EM` from foot to top, which no letter does: TeX's maths
extension font puts its big radicals at "p" to "t", and "√(Pt/N)" read "ρ Pt/N". *(Changed
W-1782)* Such a letter's picture
takes no word of three letters or more joined to it by a hyphen ("β-sulfur"): the word stays
text. *Origin:* new. *Why:* units and constants
were silently wrong by a factor of 1,000. *Could go wrong:* a font with its own layout that
puts another descending letter at "m", "b" or "l"; every glyph of the font must still agree
with the layout, and a legacy face of another script whose letters descend at random fits no
layout and keeps its text. *(Changed in WP-GJ, with W-1869: "x" and "z" prove nothing either, as "f": italic, script
and swash faces draw them descending, and an italic "x" read "ξ" in "forallx", its font's "A"
and "B" drawn. A font with a witness drawn in level and upright strokes only (a floor), at
least `SQUARE_SHARE` of its outline level or upright, the rest its rounded stroke ends, or as
one straight stroke (a slash), is a maths symbol font and keeps all its text: "⌊β⌋" with "⌊" at
"b" read "ββ", and a grammar's backslash at "n" read "ξ".)* *(Changed in WP-GJ: the outline
decides, not the layout. A font may follow one layout but for a letter or two (Symbol's, with
"γ" at "c" where Symbol has "χ"), and the layout that fitted the font's other letters gave
"χ" for every "γ". Now a witness is read only when, of the letters that any layout puts at its
code, fitting the font or not, one alone agrees with its outline: it reaches under the baseline
as the outline does, and rises above `ASCENDER_EM` as the outline does where the letter always
rises (β, δ, ζ, θ, λ, ξ) or never does (α, γ, μ, ρ, χ, …), and stands on two feet (two strokes
`FEET_GAP_EM` apart at `FEET_DEPTH` of its descender) exactly when the letter is "χ". "c" is
"γ" or "χ", both low and descending: one tail makes it "γ", two feet "χ". A glyph no letter or
more than one letter fits is drawn: a "b" that stays low (no "β"), a "w" on two feet (no "ψ",
which alphabet order puts there; a font drew "χ" at "w"). A witness that rises above the
baseline less than `LETTER_RISE` times as far as it sinks under it (a picture font's dot or disc
centred on the baseline, read "ρ" at "r" or "φ" at "u") is no letter: the font keeps its text.
*Could go wrong:* a font with its own layout putting at "b", "h", "l", "m", "n", "r", "u", "v"
or "w" a letter of the same height, depth and feet as the one the published layouts give
there; none is known.)*

**W-1869 A font that draws words in the text layer.** *(New in WP-GJ, extractor,
`textWordFonts`, for W-1862 and W-1863.)* W-1862 and W-1863 read signs and Greek letters only in
a font that draws no word, and a word was a run of `WORD_MIN_LETTERS` letters inside one text
operation. Some producers split a word over subset fonts ("organi" in one, "z" in another,
"ations" in the first) or place every letter by itself, so the font holding "z" or "x" drew no
word that way, and a "z" whose outline descends, as a swash or italic "z" does, was read "ζ" or
"×" ("organi×ations", "forallξ"). Now a font draws words when the page's text layer shows a
run of `WORD_RUN_LETTERS` letters or more that includes one of its letters, over items that
touch (no more than `WORD_JOIN_EM` apart) on one baseline at one size, whatever operations or
fonts drew them; or `WORD_MIN_LETTERS` letters in a row in one item of the font. A ligature drawn as an item by
itself ("fi", "fl") joins the word but says nothing of its font: producers put the ligatures in
an extra font beside "µ" and "β". *Origin:* new.
*Why:* a letter in an ordinary word must never become a sign or a Greek letter. *Could go
wrong:* a unit set in a sign font straight against a word ("µmol" after "per") joins it and
stays as its text layer says; five letters keep units of four ("µmol") apart from words.

**W-1866 A display's number beside its other rows.** *(New in WP-GJ, floats, the number test of
`equations`; changed W-92.)* A number set on its own baseline right of a display, level with
it, is the display's when nothing else shares its row in the column. A row of maths with no
word of prose that starts left of the display's right edge does not count: it is the display's
own (a fraction's lower row on the number's baseline, a hat set apart left of the formula), and
"(8)" was left as a lone line of text beside the fraction it numbers. *Origin:* new. *Why:*
numbers lost from their displays. *Could go wrong:* a second display left of the first on the
same row would give the first its number; a number between them is still the nearer one's.

**W-1867 A row with a limit stacked under or over a big sign.** *(New in WP-GJ, floats, the
display test of `equations`; changed W-92 and W-1420.)* A row with a script that S3 found
stacked under or over a big sign (`stackedLimit`: the "x" under a sum), with no word of prose
and within its column, is a display and is drawn whole. Only display style stacks limits; as
text the limit became an index beside the sign ("∑ₓ"). The maths share tests miss such a row
when little of it reads as maths: a letter drawn as a picture ("H(χ)" with its letter unread,
W-1863) or a letter at a Latin code that reads as Latin. *Origin:* new. *Why:* an entropy
formula went from a clean picture to flat text once its wrongly read "ψ" became a picture.
*Could go wrong:* a sentence that ends in a display-style sum with no prose word of three letters
on its own line ("so ∑ᵢ aᵢ = 1.") is drawn as a picture; its text stays in the alt.

*(Changed in WP-HC.)* A display in one column of two takes no line that runs on from its column
across the gutter into the other column's prose: S3 can join a row of the display to the line of
the other column level with it, and the display then reached over both columns, took that line
along and lost the rows above it from the picture. Such a line is text (two words of prose or
more in its runs past the edge of the column the display stands in), it starts no display and
joins no group. A display set across both columns stands in the page's frame and is not cut. Before that,
the row is cut at the gutter (`splitAcrossGutter`), before the first run past the edge of its
first run's column that opens with a letter, when its part in the column reads as maths with at
most one word of prose, the part past it holds two words of prose or more, and that part starts
after a gap (not inside a word) within `GUTTER_EDGE_EM` of the left edge of a column to the
right: the display keeps its row (and its number), and the other column's words are a line
there, read after the line above them. (A line of prose with a sign in it, in one column or
across the page, has its first part as prose and no column edge where its next run starts.)

**W-1868 A column that starts where a float starts.** *(New in WP-GJ, floats, `insertAt`;
changed W-80.)* A short line left of a float is in the float's column unless a column starts
between them; a column whose start lies within `COLUMN_START_TOL` right of the float's left
edge counts, since a display flush with its column has its ink a hair left of the column's
text (306.1414 for 306.1417). The display at the right column's top was read in the left
column before "with", ahead of the displays that come before it. *Origin:* new. *Why:* a
display out of its column and out of the order of its numbers. *Could go wrong:* a float that
starts up to 2 points left of a column it does not belong to.

**W-1794 A maths font read by its layout.** *(New in WP-GD, extractor, with W-1793.)* A font
whose outlines read at least `OMS_MIN_AGREE` signs, each at the code the TeX maths symbol
layout (OMS, TeX's cmsy fonts) gives it, and none elsewhere, is read by that layout for its
other glyphs whose text is missing or known wrong. The layout is written from the public
encoding tables (The TeXbook, Appendix F; LaTeX's `omsenc.def`, LPPL). *Origin:* new. *Why:*
arrows, relations and set signs have no outline shape the rule could read with certainty, but
a font that agrees with the layout on its bars and dots draws them at the layout's codes.
*Could go wrong:* a font with a different layout that agrees by chance on two signs; any
disagreement stops the layout.
A font named as Computer Modern's maths italic (`cmmi`, `cmmib` with their size, or the
"TeX_CM_Maths_Italic" its Type 1 version carries) is read by that font's layout, OML (The
TeXbook, Appendix F; LaTeX's `omlenc.def`, LPPL), unless an outline reads a sign OML puts at
another code: its Greek letters with no text and the "," and "." its map gives as ";" and ":"
come out right. *Could go wrong:* a font renamed after another's layout; an outline at odds
with the layout stops it.

**W-2117 TeX symbol fonts read by their published layouts.** *(New in WP-HC, extractor,
`math-fonts.ts` and `pageGlyphs` in `pdfjs.ts`.)* A TeX symbol font often reaches the PDF with
a Unicode map that leaves out some of its codes, or with none, and a reader then gives each such
code the character of the standard encoding: "≠" reads as ",", "∉" as "<", "∈" as "2", and "≅"
is a control code and is lost. A statement then says something else, or the opposite. Fonts
whose family name is that of a symbol font with a published layout are read by that layout:
the TX and PX fonts' symbol fonts (`txsy`, `txsys`, `pxsy`, `pxsys`) by OMS, and their third
symbol fonts (`txsyc`, `pxsyc`) by a table of the sign at each code. The table's facts were
checked against two published sources: the symbol declarations of the fonts' TeX packages
(`txfonts.sty` and `pxfonts.sty`, GNU GPL, which agree with each other; only the facts of which
sign sits at which code are used) and the glyph names in the fonts'
metrics (`txsyc.afm`). The two sources disagree on two codes (55 and 56), which are shown as
pictures. Each sign is written as its Unicode character; a crossed-out relation that Unicode has no
character for is the relation followed by U+0338. Only a
glyph whose text is just the character of its own code is read this way. Any other text is the
producer's map and is kept, and so are letters (W-1510 reads the capitals). A code that Unicode
cannot write, or one past the table, reads as the object replacement character, so its formula is
shown as a picture (W-1782). *Could go wrong:* a font of another layout under one of these
names; a producer whose map gives the code's own character on purpose.

**W-2119 A summation sign at a letter's code.** *(New in WP-HC, extractor, `sumSign` and
`signAtLetter` in `math-fonts.ts`.)* A symbol font that writes no words may draw the summation
sign at the code of a letter, with a map that gives the letter: "∑ 30 kb" read "g 30 kb". In such a
font (W-1862), a glyph is read as "∑" when its outline is a summation sign. That means one contour
with a point at each corner of its box (the two bars), and a corner in the middle of the box whose
neighbours along the outline lie well above and well below it (the diagonals meeting). It must
also reach well under the baseline, as a large operator does. A capital sigma stands on the
baseline and is left alone. A "Z" has no middle corner. An "E" has middle corners, but their
neighbours lie beside them. *Could go wrong:* a decorated letter of a symbol font drawn as one
zigzag outline below the baseline.

**W-1787 Only a maths font is read.** *(New in WP-GD, extractor, with W-1793.)* W-1793 and
W-1782 touch a font only when it shows it is a maths font: it follows OMS or OML (W-1794), or
its outlines read at least `MATHS_MIN_SIGNS` different signs ("=", "−", "+", "±", "×", "′")
for glyphs whose text is a Latin-1 suspect, or, for glyphs with no text at all, those or a
bracket. A bar never counts, nor a dot. Any other font keeps its text as before, unread
glyphs included. *Origin:* new. *Why:* legacy Indic and Arabic faces map their letters to
Latin codes: "A" draws a danda, "¼" and "½" parentheses, the hyphen has no text; read as maths,
their pages filled with pictures and stray signs. *Could go wrong:* a broken maths font with
one kind of sign on a page stays as it was.

**W-1782 An unread glyph is drawn as a small picture.** *(New in WP-GD; S3 marks, S16 draws,
`s3-inline-pictures.ts`, `s16-inline-pictures.ts`.)* A glyph that W-1793 and W-1794 cannot
read but that has ink is marked unread. In its line, the unread glyph and the runs set against
it without a space form a stretch (at most `PICTURE_MAX_CHARS` characters); the stretch is
cut from a render of the page at `INLINE_PICTURE_PX_PER_EM` pixels per em (a page's pictures
share renders of at most `INLINE_PICTURE_RENDER_PX` pixels), padded by `PICTURE_PAD_EM` left and
right and `PICTURE_EDGE_EM` above and below, with other text masked out, and shown in its place as an image set on the
line's baseline, with its width and depth in em and the best text as its alternative
(W-1788). Where pictures are not drawn, or the stretch has a space, the
unread glyph keeps the text its font gave (a Latin-1 suspect such as "¼" is carried as one of
U+FFF0 to U+FFF6 for this), or U+FFFD when the font gave none: without a picture the page reads
as it did before. *Origin:* new. *Why:* a symbol must never be dropped
silently; a picture keeps it readable. *Could go wrong:* a picture is larger than its text in
the file, and on a dark screen it shows the page's colours (KOReader inverts it with the page).
*(Changed in WP-HC.)* When the unread glyph's own run holds no word (two letters in a row), the
stretch takes no run beside it that holds one: "IL-9R" before an unread "α" and a primer's long
run of letters before its prime ("5′-cgcgg…-3′") stay text, and the sign alone is drawn. *Why:*
the whole name was one picture, and a prime by a long word came out as U+FFFD (the stretch was too
long to draw). *Could go wrong:* a function name set against its argument's sign ("log" before an
unread sign) stays text beside the picture; it reads the same.

**W-2026 A note's number beside an unread glyph stays text.** *(New in WP-HF; S3, with W-1782.)*
The stretch drawn as a picture does not take a raised number of one to three digits that follows a
word of three letters or more, or its closing punctuation: it is a note's number and is linked to
its note. After a digit or a single letter it is a power, and is drawn. *Origin:* new.

**W-2027 A picture's mark is one piece.** *(New in WP-HF; S15 and S18.)* Between its stages an inline
picture is a mark in the text (W-1782). A link takes the whole mark, when its rectangle covers
enough of it (W-103), or none of it, and never lands on the words inside one; a note's number is
never looked for inside one (W-72). *Origin:* new. *Why:* a link over part of the picture cut the
mark in two: the picture was lost, and its signs (U+FFF9 to U+FFFB) and id stood in the text.

**W-2028 No part of a mark is written.** *(New in WP-HF; the writer.)* Should a mark still be cut, its
signs and its id are left out of the pages, the contents and the metadata, and its alternative
text is kept. *Origin:* new.

**W-2036 An object's place in the text is no glyph.** *(New in WP-HI; extractor.)* U+FFFC in the
document's own text (or a bookmark's title) marks where a word processor kept an embedded object,
such as a comment's anchor. It is left out before the glyphs are read, so only our own unread
glyphs (W-1782) carry that character. *Origin:* new. *Why:* each was taken for an unread glyph and
drawn, with the words set against it, as a small picture; before that, readers showed a box.

**W-1783 A page gains at most so many inline pictures.** *(New in WP-GD, S3, with W-1782.)*
After `INLINE_PICTURES_PER_PAGE` pictures, a page's further unread glyphs keep their font's
text, or U+FFFD (W-1782). *Why:* a font whose glyphs are all unread would make a page of pictures.

**W-1784 Text painted in the paper's colour.** *(New in WP-GD, extractor, after W-133.)* A
text item filled white (or nearly) in an ordinary render mode, whose box meets no path or image
painted on the page, is not shown: it is invisible on the page. It goes to the drop ledger.
Text in render mode 3 (the invisible layer over a scan) is not touched by this rule. *Origin:*
new. *Why:* some producers draw a white full stop after every formula, which came out as
stray dots in the text. *Could go wrong:* white text on a dark panel drawn as an image or a
path is kept, because its box meets that panel. An item is dropped only when every run in it
is white. When ink follows in the same item (a white full stop, then a subscript's digits:
".13"), the item stays; only a white lead of punctuation is cut from its start and ledgered,
so the digits are never lost. An inked run counts as part of the item when it starts within the item's width
and at most `PAPER_SHIFT_EM` of its size above or below (a subscript's offset), or when it
follows on from the white run without a move.
Where the ground under the text is not known, the text stays: "painted" takes in every path,
image, inline image and image mask (in form XObjects and groups too, under their transforms
and clips; a stroke as wide as its line width, half on each side), fills in a pattern colour, a shading (`sh`) as far as its clip or, with no clip,
the whole page, the whole page when the page has more paths than are read
(`MAX_PATHS_PER_PAGE`), the rectangle of every annotation but links and popups (their
appearances are drawn over the page), and any text drawn in ink at least the white text's
size whose box holds the white text's middle (a white digit on a dingbat's black disc).
White under a blend mode other than normal, a soft mask or a transfer function is not taken
for white. Runs are matched to items by their font, and the font in force is restored with the rest of
the graphics state: an inked copy drawn over a white one after a form that set its own font
still counts as ink.

**W-1788 A plus-minus and a ring read from their outlines.** *(New in WP-GD, extractor, with
W-1793.)* W-1793's outline reader also reads "±": one contour whose corners all lie on a thin
upright stem down its middle, on a bar along its foot or on one bar across its middle, both
bars reaching both sides and only the stem reaching the top (at most
`PLUS_MINUS_MAX_POINTS` corners), or a plus over a straight bar of its own width; and "∘": two
round curved outlines sharing a centre within `RING_CENTRE_EM`, one inside the other, at most
`RING_MAX_EM` wide, clear of the baseline by `RING_RAISED_EM` and centred between
`RING_AXIS_EM` (the maths axis). A ring higher up (a degree sign) is left unread. These signs
do not count towards W-1787. An inline picture's alternative text (W-1782) is its readable
part, each unread glyph a space, or the word "symbol" when no letter or digit is left: it
never holds U+FFFD. *Origin:* new. *Why:* a plus-minus and a ring operator with no text came
out as pictures whose alternative text was U+FFFD, which cannot be searched or read aloud.
*Could go wrong:* "⊥" has no middle bar, "†" no foot, "Ŧ" its bar at the top, a letter "o"
sits on the baseline, and a capital "O" is wider: none reads as these.

**W-1790 A negation slash over a relation is the negated relation.** *(New in WP-GE, extractor,
with W-1353 and W-12.)* TeX's \not and the slash of \notin are glyphs of their own: the text
layer holds the relation and a slash beside it ("∈" then "/"), or a combining long solidus
(U+0338) of no width just before the relation's item ("̸" then "= 0."). A slash item whose middle
lies on the first glyph of one item on its baseline (within `NEGATION_BASELINE_EM` of the
slash's size, the sizes within `NEGATION_SIZE_RATIO` of each other, from `NEGATION_LEAD_EM`
before the item's start) whose first character Unicode composes with U+0338 into one character
becomes that character ("≠", "∉", "≢", "≮"), and the slash goes. A slash over a letter, a digit,
two candidates or none stays. *Origin:* new; W-1353 joins a slash that ends a run in S3, this
one the separate slash items the extractor gives. *Why:* "x ∈/ K" and "a ̸= 0" read wrong and
break search; the combining solidus joined the character before it ("ã̸"). *Could go wrong:* a
fraction slash between digits ("1/2") is over no relation and stays; a "/" set over "=" on
purpose is very rare and would read as "≠", which looks the same.

**W-1791 A wide accent's size selector goes.** *(New in WP-GE, extractor, with W-116.)* A TeX
engine maps the larger sizes of a maths font's wide accents to the spacing accent followed by a
variation selector naming the size (U+FE01 to U+FE0D): "˜︁", "ˆ︂". After a spacing accent (a
modifier symbol, or the modifier letters ˆ ˇ ˉ) the selector goes, so W-116 and W-12 set the
accent on its letter ("r̃"). Brackets, roots and big operators with a selector keep it.
*Origin:* new. *Why:* the selector stopped W-116 from seeing an accent, so "r̃" came out as
"˜︁ r" with the accent on a line of its own, tearing the sentence. *Could go wrong:* no standard
variation sequence uses a spacing accent, so nothing a font meant is lost.

**W-1740 Glyphs read from their font's own tables.** *(New in WP-GB; extractor,
`src/extract/font-tables.ts` and `src/script/shaped.ts`; extends W-1181.)* In a composite
TrueType font with an identity encoding, whose program is in the file with its `cmap`, a glyph's
text is checked against what the font says it is: the characters the `cmap` gives it, or, read
backwards through `GSUB` (single, alternate, ligature and contextual substitutions, up to
`MAX_DEPTH` deep), the characters it is shaped from. Only a page that draws letters of a shaped
script (Hebrew, Arabic, the Indic scripts but Bengali, Thai, Lao) or unreadable characters with such a font
has its fonts read, from the bytes already in hand; there is no second pdf.js pass. A reading is
taken only when it is the glyph's only one and differs from the PDF's text; letters whose joined
forms look alike (ى, ي and ی) agree. It is put into the text items as W-1181 puts a glyph's
name. An ASCII digit
mapped to another digit, or to nothing, is read too ("2016" came out as "7106"). A private code the
`cmap` also gives a glyph does not count as a second reading. What is kept as the PDF has it: a
digit of the script keeps the ASCII form it is mapped to, with the glyph's value; a
point or a comma; a letter the font reads only as a dotless body (its dots are glyphs of their
own); a vowel mark mapped to a space. A letter drawn in two glyphs and mapped whole to one of
them ("أ" beside "لا") gives its mark to the glyph that holds the letter. A mark mapped with
another its glyph does not draw ("ָּ" for "ָ") loses it only when the letter it stands on is read
with that mark, so none is lost or doubled. In a font with one
wrong Indic glyph every glyph is in drawing order, so the text is put back in writing order: a
vowel sign drawn left of its syllable goes after the syllable's letters, a reph goes before
them, the two halves of a split sign join, and Thai "ํ" and "า" become "ำ". Pieces of a word that
touch (`PIECE_GAP`) are put in order together. ActualText (W-119) still wins where a span has it.
*Why:* a word processor builds the ToUnicode map from the syllables it shaped and hands out their
letters glyph by glyph, so a lam-alef is mapped to a lam ("السلم" for "السلام"), a Thai "ำ" to
"า", digits to each other, and Indic signs come before their letters. The font still holds the
right answer. *Could go wrong:* a font whose tables lie; a sign moved by hand under an earlier
letter is read where it was drawn. A font with no `cmap` in the file has nothing to read and is
left as it was, W-121 included. Bengali is left out: the one book it was tried on, a budget
speech, gained right prose but kept wrong words from a font without tables, so W-121 still refuses it.

A letter the PDF maps to a space is in no text item, only a gap. It goes to the item it is drawn
beside, also in a PDF that places every letter with a move of its own, when the move ends where the
last glyph did (`PIECE_GAP`) or, after a white glyph, up to `SPACE_GAP` on. One that still finds no
item is treated as W-1750 treats a sign read in part: it is in the drop ledger, and a book whose own
text is broken stays refused. *Why:* a Hindi book converted without two of its letters
("दि ाई" for "दिखाई").

A page repaired this way can also hold a legacy font, whose letters come out as Latin ones. With
200 Latin letters and more than `LEGACY_PAGE_ODD_MIN_FRACTION` (0.2) of its Latin words odd ones,
such a page counts as broken (W-121) whatever the book declares, and is kept as a picture (W-450)
when a minority of the pages are like that. W-121's own 0.05 is too low here: an English
reference list or budget line beside repaired text reaches it with its addresses and
abbreviations.

**W-1910 Hindi fonts from before Unicode.** *(New in WP-GS; extractor `readLegacyFonts`,
`src/script/legacy-hindi.ts`.)* Kruti Dev, DevLys, Walkman Chanakya, Chanakya and their many copies
draw Devanagari at the codes of Latin letters, and a PDF gives those letters: "tyok;q" for "जलवायु".
Such a font is told by its advance widths: the keys of the vowel signs, drawn over and under their
letters, take none (at most 60 thousandths of an em; two such keys at least), and the keys of letters
do (three at least). No Latin font has an "s", a "q" and a "w" without a width. A page that draws too
few of them to tell (a heading, a font used for its full stops) goes by the font's name, never
against the widths, and never for a font that has Devanagari characters of its own. There are three
tables: the typewriter layout; its variant whose "Q" is only the right half of क, फ, ऊ and क्त, with
other keys for digits; and the layout made for typesetting, with the companion font that holds the
Vedic accents. The tables were written from the drawn shapes. The text is then in drawing order and
is put in writing order as W-1740 does. Text in a real Latin font on the same page stays Latin.
*Why:* whole Hindi books came out as Latin letters, in capitals at that, and were handed out as good
ones. The capitals came from W-664, which took the typed case for noise. Fonts of one layout differ in a few keys (brackets or ";" and "द्ध"; "त्र" with or without
its stem), which their widths tell.

**W-2050 A typewriter layout with keys of its own.** *(New in WP-HM; `legacyReading`, `drawsOnly`;
extends W-1910.)* The Manu fonts, made for Sanskrit, follow the typewriter layout but draw
Devanagari digits, a visarga at the colon's key, letters below others ("ङ्ग"), and Vedic accents
(strokes over and under the letters, some with a numeral). Their table was read from the glyphs
beside the printed page. Another font may differ in a few keys, so the table is used only for a
font of that name that draws no key outside it, and whose widths agree: the stem of "ा" is
narrower than any letter, or, on a page without a stem, a sign takes no width. A font of that
name that fails this is not read, and W-1911 can refuse its page or its book. Not read right: a
stem or a vowel sign typed after an accent with a numeral (six words in 90 pages).

**W-2051 The Nepali layout.** *(New in WP-HM; `legacyReading`, `drawsOnly`; extends W-1910.)* The
Preeti fonts put letters on the keys that sound like them ("k" is "प", "u" is "ग"), vowel signs on
the brackets and digits over the number row. Their table was read from the glyphs beside the
printed page, and has only the keys seen there. It is used under W-2050's conditions: the name, no
key outside the table, and a stem of "ा" (key "f") narrower than any letter.

**W-2052 One key for the visarga and the colon.** *(New in WP-HM; extractor `readLegacyFonts`,
`VISARGA_OR_COLON`.)* The Nepali layout draws both with one key. Right after a letter or a sign it
is a visarga ("नमः"); after a space, or set apart by a move, it is a colon ("आसन :"). A colon typed
right after a letter would be read as a visarga; the book this was made from has none.

**W-1911 A legacy layout that is not known.** *(New in WP-GS; `drawsSigns`; S1 `legacyChars`; extends
W-121 and W-450.)* The same kind of font exists for Nepali, Telugu, Bengali and others, and can't be
read here. It is recognised on a page by its text: at least three different Latin characters take no
width, accents apart, and they make up 5 to 50 % of at least 40 characters. Fonts of Latin
letters have none; the legacy fonts seen have 6 to 23 %. A font that maps more of its text to letters
of another script than to Latin characters is not one: its few Latin characters are signs that its
map left out. Nor is a subset that draws at least three control codes (U+0002, U+0003 …): it numbers
its letters from 1 up, as no keyboard does. When more than `LEGACY_CHARS_MAX_FRACTION`
(0.2) of the book's characters are in such fonts, the book is refused as W-121 refuses it, whatever
language it declares; when a minority of its pages are, those are kept as pictures (W-450).

**W-1912 Signs typed in the order of the eye.** *(New in WP-GS; `writingOrder`, `compose`,
`shapedItems`, `isVisarga`.)* In these fonts a letter is often a half letter and a stem, which make
the whole letter, also with a sign drawn between them ("श्र्", "े", "ा" are "श्रे"); a sign drawn over or
under its letter can be typed after the space that follows its word, or twice (one that stands
beside its letter is left where it is); the hook that makes "इ" an "ई" is that of a
reph; a dot can be typed before its letter; a Vedic accent goes after its whole syllable, once,
though it is drawn under each part. The parts can come from two fonts. The colon's key also draws the
visarga: it is one inside a word, and after a word of a short list that ends in one ("अतः", "प्रायः");
elsewhere it stays a colon. "ि" typed after a half letter
belongs to that letter's syllable, and a dot drawn over the half letter waits for the letter after
it. The tail that makes "क" of "व" also makes "झ" of "भ" and "क्र" of "त्र", and can follow a "र" drawn
below its letter ("कुफ्र").

**W-1913 A rule typed under the running heads.** *(New in WP-GS; S5 `typedRules`.)* A line that is one
sign repeated at least 20 times ("~~~~") at the same height on at least half of the pages goes with
the running heads. *Why:* it came out as a line of text on every page, in the middle of paragraphs.
A form's lines to write on stand at many heights and stay.

**W-1916 A lone bullet is no formula.** *(New in WP-GS; extends W-92.)* A row's piece that is only a bullet
("•", "▪", "●" …) is never a display equation, though its font is one of signs. *Why:* the bullet of a
right-to-left list stands far to the right, apart from its text; it was taken for a display, and the item's
lines were drawn into its picture.

**W-1917 An item's number in two styles.** *(New in WP-GS; extends W-62; S10 `itemContent`.)* The marker is
taken off the item's text also when it is set in more than one run ("25" bold, its full stop plain).
*Why:* the number stood twice ("25. 25. …").

**W-1741 A sign the font's `cmap` leaves out.** *(New in WP-GB; `missingSigns`.)* A subset can
drop the character of a sign that is never drawn alone (Tamil "ு", always inside a letter's
form). When at least `MIN_SIGN_FORMS` forms of a letter and one unread glyph are all mapped to
that letter and the same single sign, the unread glyph is that sign. Forms that disagree leave it
unread, and a glyph the tables form themselves (a reph with an anusvara) is read from its parts. *Origin:* new.

**W-1749 A mark drawn inside another sign.** *(New in WP-GB; `contextRules`, `WITH_MARK`.)* Some
fonts draw an "ि" and the anusvara, candrabindu or reph at its syllable's end as one glyph: a
contextual rule of the `GSUB` swaps the sign for the joined form and takes the mark away. The form
then reads as the sign and the mark ("सिंह", not "सिह"). A rule that swaps the sign and leaves the
mark drawn gives the sign alone. *Origin:* new.

**W-1750 A joined sign read only in part.** *(New in WP-GB.)* Where a rule takes something away for
a form and the tables leave open what it is (more than one mark, or no single reading), the form
keeps the text it has and nothing else changes: every other glyph of the font is still read. Each
one drawn is in the drop ledger. A book with any of them is read once more without the tables, and
W-92, W-121 and W-157 judge that text, the PDF's own: a book they refuse stays refused rather than
lose marks without a trace, and a book they pass keeps its repairs. *Origin:* new.

**W-1742 Private codes of Thai fonts.** *(New in WP-GB; S2, `plainThaiForms`.)* On a page with
Thai letters, U+F700 to U+F71A become the plain letters and marks they stand for. *Why:* Thai
fonts made for Windows draw a mark moved left of a tall letter or lowered onto a bare one, and a
letter without its tail, as glyphs with these codes; no other font shows them. *Origin:* new.

**W-1743 A glyph read from its outline.** *(New in WP-GB; `outlineReadings`, `renameByGlyphs`,
`joinReadMarks`, `parallel-text.ts`.)* Some programs write subsets with no `cmap`, `GSUB` or glyph names, and leave
the glyphs that stand for several characters out of the ToUnicode map ("ਮੈਂ" came out as "ਮ1",
"أُحِبُّ" without its hamza and shadda). On the pages W-1740 looks at, such a glyph of a font without
tables is compared with the font's mapped glyphs. It is read only when every contour of it is one
of theirs, in the places those have to each other, and the parts make one letter with its signs or
signs alone. Arabic: marks only, because one letter body can stand for several letters. A fatha and
a kasra are one stroke, told apart by its place over or under the hamza or shadda. The hamza is
what "أ" has more than "ا", or a mark under the line with a vowel. The shadda is mapped, or the one
other mark drawn with two or more different vowels. Everything else (a contour nothing explains, a
shape two characters have, two letters in one glyph) stays as it was. An
Arabic mark goes to the letter drawn before it, whether pdf.js dropped it (its code reads as white
space, `<` or `>`) or made it an item of its own. In the ligature of lam and alef the hamza and its
vowel are the alef's (W-1620). *Evidence:* narrow. It was made from Arabic and Punjabi picture
stories and changes one other publisher's Hindi files; no third publisher was found. *Origin:* new.

**W-1745 Letters printed apart.** *(New in WP-GB; extractor, `src/script/unjoined.ts`.)* An Arabic
letter drawn in its final or isolated shape is not joined to the next. When it is a text item of its
own, belongs to a letter that has joined shapes, and the next letter of its font touches it, a
zero-width non-joiner (U+200C) follows it. The shape is read from the page's glyphs, since pdf.js
gives some shapes as their base letters; the items must follow the glyphs one for one. *Why:*
without it the reader's shaping joins a Persian verb to its prefix, which the page prints apart.
*Evidence:* narrow, one publisher's Persian stories. *Origin:* new.

**W-2131 A joined letter alone is a word or a piece of one.** *(New in WP-HY; S2 `closeLetterSpacing`, S3 drop caps;
changes W-09 and W-10.)* Letters of Arabic and Syriac join, so words are not letter-spaced with gaps: a word of one
letter ("و", "and") between two others keeps its spaces, and so does a list of four letters or more, such as an alphabet. A line of single letters alone, or
with gaps over `JOINED_SPACE_MAX_EM`, is still one word pulled wide. A big letter is no drop cap but a piece of a title
drawn letter by letter. *Why:* "فرهنگ و هنر" lost its spaces, and big titles fell apart. *Origin:* new.

**W-2132 A non-joiner drawn as a blank.** *(New in WP-HY; extractor `applyActualText`; extends W-119 and W-1745.)*
Browsers draw the zero-width non-joiner (U+200C) as a blank glyph that pdf.js gives no item for; only the
ActualText of its span says it is there. Where such a span stands between two items of Arabic letters that touch
(`NON_JOINER_TOUCH_EM`), the non-joiner is written after the first. *Why:* Persian words such as "می‌شود" were
joined into one. *Origin:* new.

**W-1746 A section's title over its first subsection's, right to left.** *(New in WP-GB; S14,
`rightToLeftHeads`.)* A verse block of exactly two lines is two headings when both lines read from
right to left, are wholly bold, not smaller than the body, start at one right edge (SAME_LEFT_TOL),
are each narrower than half the measure (SHORT_TITLE_SHARE), hold a word of two letters or more, do
not end in a stop, semicolon or colon, are set in the style of a heading of the book, and either
the second opens with a number or letter of its own ("4.א. השווי", "1-2 التساؤل") or the pair is
the first thing on its page with its narrower line first (a title that broke over two lines fills
the first). *Why:* S9 reads two short lines as verse, so S14 saw no heading, and
W-768 compares left edges, which tell nothing in right-to-left text. Two bold lines elsewhere on a
page can be a line of a poem or one title set on two lines, so they stay. *Origin:* new.

**W-720 A blank ActualText span is no cluster.** *(New in WP-AJ; extractor, W-119.)* A span
whose ActualText is blank (a space, or only control characters) writes no item, and it is not
the "span before" that the next span's repeat test compares with. *Origin:* new. *Why:* two
blank spans in a row made the second compare with the slot the first never filled, which held
the next entry (a marked-content marker), and the extractor threw on its missing transform; a
Hebrew book whose word spaces were drawn as blank spans failed to convert at all.

**W-721 A TrueType font's unmapped glyph 3 is its space.** *(New in WP-AJ; extractor, after
W-127, before S1.)* In a TrueType or CID TrueType font, glyph 3 is the space by convention, and
a subset font whose Unicode map leaves it out comes out of pdf.js as U+0003. Read U+0003 as a
space in such a font, unless the same font also gives U+0001 or U+0002 on the page: then its
low codes are the glyph numbers of a font with no map at all, and they stay garble for S1
(W-92). Other font types are left as they are. *Origin:* new. *Why:* Japanese books set in
Mincho fonts with such a map showed every space as a control code; 4% of a book's characters
counted as garble and it gave up (W-92), while its text read well once the code was a space.

**W-722 The glyphs after the space follow the standard order.** *(New in WP-AJ; extractor,
with W-721.)* The standard TrueType order goes on after the space: glyph n draws the character
n + 29 (glyph 4 is "!", 19 is "0", 36 is "A", 97 is "~"). A map that leaves out the space often
leaves out the whole printable ASCII run, and pdf.js then gives the glyph number: digits as
U+0013–U+001C, "back" as "EDFN". In a font W-721 reads (U+0003 on the page, TrueType, no U+0001
or U+0002), the other control codes up to U+001F are read in that order. Its printable codes up
to U+0061 are too (not the space pdf.js puts between items), when all the font gives on the
page is codes up to U+0061 and white space, with a letter from "A" to "Z" or "a" among them.
A map that leaves out only the space still gives the font's other letters (Hebrew, kana,
lowercase Latin from "b" on), while a font with no map for the ASCII run gives nothing past
U+0061 below glyph 98, and its lowercase Latin comes as "D" to "]". A font that gives only
figures and symbols keeps them: figures are what a mapped font of note numbers gives, and
capitals "M" to "V" in glyph order too, so the two cannot be told apart. *Origin:* new.
*Why:* once W-721 let a Japanese book through, its Latin words and digits in the same fonts
read "EDFN QXPEHU" ("back number"), "5DGLR *D *D" ("Radio Ga Ga") and as control codes; a
Persian book's page numbers likewise. A first version that only asked for no lowercase letter
turned the mapped note numbers of a Hebrew book's own note font, and the figures in its Hebrew
font, into capitals ("7" read "T").

**W-723 A number past the column block's foot is no column piece.** *(New in WP-AJ; W-158's
turn, `src/script/vertical.ts`.)* On a page turned for vertical writing, the column block runs
from the top of its highest lettered column glyph to the foot of its lowest. An upright piece
with no letter of the vertical scripts that lies more than `BLOCK_GAP` (0.5) × its size past
either end is not set in a column, even when it stands in a column's line or continues its
chain of stacked glyphs: it keeps its upright place (a page number, a running head), where S5
finds it. Two kinds of piece stay in their column all the same. The first is a piece set only
in the vertical scripts' own glyphs and full-width forms, cell by cell: note numbers in
full-width figures that open every column, even past a blank cell, and a stop hung below a
column's foot. The second is a piece that runs on from a lettered glyph along its own column,
each piece within `BLOCK_GAP` of the last, through pieces of other glyphs (half-width note
numbers between half-width brackets), or that has column pieces touching it on both sides
(half-width figures between full-width brackets). A full-width piece passes no such run on: a
page number set just under a hung stop stays out. *Origin:* new. *Why:* a page number set
under the columns' common foot was read as the last piece of the column above it; once W-722
read its digits, "ジュ 22 ーシー" broke a word across the page turn, and the number was not
dropped as a page number. A first version without the two exceptions cut the note numbers off
two books' vertical note pages ("（７）" read "（ （ （" on a line of its own).

**W-724 A font in glyph order only in part is left as it is.** *(New in WP-AJ; extractor,
with W-721 and W-722.)* A font W-721 would read that, on the page, gives codes past U+007F and
more capitals "A" to "Z" than letters other than "A" to "Z" and "a" is left with its codes: its
capitals are glyph numbers of lowercase letters, and its accented glyphs, past glyph 97, follow
no fixed order, so neither W-721 nor W-722 can make it read. Its control codes stay, and W-92
gives up on a text layer that cannot be read. *Origin:* new. *Why:* with W-721 and W-722 a
French book's bibliography font lost its control codes but kept its shifted capitals ("OHWWUH"
for "lettre"), and the book came through with more than half its lines unreadable instead of
giving up.

**W-740 A sentence that wraps onto a new left goes on.** *(New in WP-AK; S9 `segmentEnd`,
`wrapsOnto`; changes W-36 (h).)* Text set round an inset changes its left edge mid-paragraph: the
lines beside a drop cap drawn as a picture, a pull quote or a photo set into the column start
further in, and come back out once past it; a centred pull quote moves its left on every line.
A new left that is not the segment's second line used to end the segment. Now L2 goes on in
L1's segment, its left taken as one of the segment's, when L1 ends in no stop, question or
exclamation mark, ellipsis, colon or semicolon (closing quotes and brackets stripped first; a
dash may close an aside mid-sentence) and L2 starts in lower case, at L1's size, with neither
line a list entry, scene break or contents entry. *Origin:* new. *Why:* magazines cut a
sentence into two paragraphs wherever an inset moved the left edge ("stopped by the" /
"police"), set a pull quote one line to a paragraph, and split an article's first lines off
beside its drop cap; captions then landed mid-sentence between the pieces.

**W-741 A line set short mid-sentence ends no paragraph.** *(New in WP-AK; S9 `softBreak`;
changes W-36 (f).)* (f)'s "a justified line that stops short of the right edge" no longer ends
a paragraph when W-740's test says the sentence runs on into L2 (no stop at L1's end, L2 in
lower case at the same size). A word broken at the line's end ("equip-" / "ment") is such a
case. *Origin:* new. *Why:* a column set narrower beside a pull quote that is no S9 obstacle,
or a pull quote in display type, stops short of the region's right edge on every line, and (f)
broke the paragraph there, hyphen-broken words included.

**W-742 A display pull quote takes its credit line.** *(New in WP-AK; S6 `pullQuotes`; changes
W-381.)* A quote in display type (W-381) takes up to `PULL_CREDIT_LINES` (2) whole lines set
under it in type smaller than the body (by more than `SAME_SIZE_TOL`), inside its width (±0.5
em), each starting within `PULL_MAX_STEP` of its own size below the quote's foot. *Origin:*
new. *Why:* the credit line ("Name, Institute") under a quote set across the gutter was left as
a band of its own, which cut both columns at its height, so each column's lower half was read
after the other's upper half and the quote's credit landed between them.

**W-743 Page 1 drawn as the cover shows its pictures once.** *(New in WP-AK; S16
`placeFigures`, `placeFloats`; changes W-82 and W-151.)* When page 1 is drawn as the
cover, whole (W-82 step 2) or as its page-sized picture with all that is drawn over it (step 1),
and its text stays in the book (W-151 and step 1's word test), the book has more pages and page
1's largest picture (an image or a float region) covers at least `COVER_PHOTO_SHARE` (0.5) of
the page, its pictures are not placed in the text again: its images are dropped with the reason `cover`, and its float regions with no
text line inside them are left out. A float region holding text lines is still placed, so no
text goes. *Origin:* new. *Why:* a magazine's cover photo under its masthead (less than
`COVER_IMAGE_AREA` of the page) came after the cover page as a second, near full-page picture of
the same cover. An article's first page drawn as the cover (a figure under a quarter of the
page) keeps its figures in the text.

**W-744 A ragged box set narrower than its region is prose.** *(New in WP-AK; S9 `isVerse`;
changes W-38.)* Where the sentence runs on from L1 into L2 (W-740's test), W-38 measures L1's
room to the segment's own widest line as well as to the region's edge: the line had room only
when L2's first word would also fit before the segment's widest line ends. *Origin:* new.
*Why:* a ragged box set into a wider region (an article's standfirst, a caption, a sidebar,
a publication note) wraps where its next word passes its own measure; against the region's
edge every line had room, so the box read as verse and every line stayed a line of its own.
Lines that start with a capital or follow a stop are measured as before, so verse keeps its
rows.

**W-745 A dash that opens a line mid-sentence is no bullet.** *(New in WP-AK; S9 line facts;
changes W-62.)* A line whose marker is a dash (– or —) is no list entry when the line above it
in the region is no list entry, is at its size, and ends in none of W-740's stops (closing
quotes and brackets stripped), and the word after the dash starts in lower case. *Origin:* new.
*Why:* an aside set off by dashes that wrapped to start a line ("… and fundamental analysis" /
"— estimating a firm's intrinsic value …") became a one-item list, cutting the sentence in two.

*(Changed in WP-AN.)* Also a hyphen after a word, a figure or a comma, and at a region's first line against the region read before (W-808).

**W-780 Rival grid gutters: the one a column runs through gives way.** *(New in WP-AM; S6
`fitGrid`; changes W-117.)* Grid gutters closer together than a column's room (W-24's
COLUMN_MIN_CHARS_PER_ROW at half an em each) are rivals, not two gutters: the odd and even pages'
copies of one gutter, or two layouts' gutters in one magazine. A rival that lines narrower than
the page (GRID_PAGE_WIDE) cross in more than COLUMN_CROSS_FACTOR of the page's rows is dropped
when another rival within that room is crossed in no more rows. *Origin:* new. *Why:* with
several grid gutters, W-117's column-wide measure is 1.5/(n+1) of the text width, narrower than
the body's measure; the body lines did not count as crossing the wrong rival, which then cut every
body line into a band of its own, woven with the chart labels or the pull quote beside it.

**W-781 A thin run of cover that reaches the text's edge is looked at again.** *(New in WP-AM;
S6 `findGutters`; changes W-23.)* W-23 finds a gap as a run of 1 pt cells that at most
COLUMN_CROSS_FACTOR of the rows cover, and a gap may not touch the text's edge. When such a run
reaches the edge, the rows that reach into it (not counting a float's caption lines, which W-114
places) are counted; with COLUMN_MIN_ROWS or more of them, the run's cells are searched again at
COLUMN_CROSS_FACTOR of those rows, and each run found there with text on both sides is a gap like
any other (W-321's width, W-24, `sideColumns`, W-520 still judge it). *Origin:* new. *Why:* a pull
quote, a side box or a column that runs short beside a picture stands on the page's thin side:
judged against all the page's rows, every cell beside it had thin cover up to the page's edge, so
no gap was found and the block was read row by row with the column beside it. Such a run's gap
counts only when the text on its two sides stands side by side: COLUMN_MIN_ROWS lines or more on
each side share some height with a line on the other side (`beside`). A byline that ends above
the column to its right is read before the column in one column too; a gutter between them only
cut the column's paragraph from the page-wide text it runs on into.

**W-782 W-520's side gap by its real width.** *(New in WP-AM; S6 `findGutters`; changes W-520.)*
The side block's gap must be COLUMN_MIN_GUTTER_EM wide by W-321's real width (from the last span
end to the next span start), not by its count of whole 1 pt cells. *Origin:* new. *Why:* a span
that ends or starts inside a cell blanks the whole cell, so a 13.8 pt gap counted 12 cells, under
1.5 em at 9 pt, and a pull quote beside a column was woven into it.

**W-783 A ragged column's sentence wraps onto a capital or a figure.** *(New in WP-AM; S9
`softBreak`, W-38; changes W-38.)* W-38 does not end a paragraph at a line that had room when the
sentence runs on: L1 ends in a word or a comma (none of W-740's stops), L1 and L2 are in one size,
neither is a list entry, scene break or contents entry, and L2's first word would not have fitted
within the segment's own measure (the widest of its other lines at L1's left, at least two of
them). *Origin:* new. *Why:* a ragged left column whose region starts at the page's margin is
measured to the page's right margin, so every line had room against it, and a line starting with
a capital or a figure ("young people in" / "England aged …", "is almost" / "200,000 young people
…") started a paragraph mid-sentence. Case alone is not the test: the line above must have wrapped
at its own measure.

*(Changed in WP-AN.)* The own measure is taken within OWN_MEASURE_REACH lines of L1 (W-809), and a number at L2's start is measured with the word after it (W-804).

**W-800 W-30 leaves hanging-indent blocks out of the indent estimate.** *(New in WP-AN; S7
`indentOffset`; changes W-30.)* In each region, a hanging pair is a full line at the region's
left followed by a line further right. Where a region's hanging pairs at one offset are
HANG_MIN_PAIRS or more and at least as many as its first-line pairs there, that offset is the
region's hanging indent: neither its first-line pairs nor the lines starting there count for
W-30. Step 2's cluster must also hold STEP2_MIN_SHARE of all line starts. *Origin:* new. *Why:*
in endnotes set with a hanging indent, each turnover line that fills the measure is followed by
the next note's first line further left, so it passed for an indented first line. An unindented
report with many pages of notes was given a 1 em indent, and S9 then cut every note at its
turnover line. Once those lines no longer count, step 2 could take a few pull quotes' hanging
quote marks among a thousand lines, so the cluster needs a share as well as a count.

**W-801 Endnotes numbered with no stop.** *(New in WP-AN; S9 `softBreak`, `bareSeriesNext`.)*
Inside a prose segment, L2 starts a new paragraph when it opens with a bare number (one to four
digits, a space, then no digit) one more than the bare number that opened the item above it, at
the same left, with at least one turnover line of that item set further right. *Origin:* new.
*Why:* notes such as "136 Ahdoot, …" / "137 Climate …" carry no list marker (no stop or bracket),
and their turnover lines fill the measure, so no other signal ended a note: whole pages of notes
ran together. Without a turnover line between them, two numbered lines can be two rows of
figures, so the rule waits for one.

**W-802 Text that wraps at one left is not verse.** *(New in WP-AN; S9 `isVerse`; changes
W-38's verse test.)* A segment is not verse when its sentences run on (W-740's test) from a line
that had no room into a line at the same left VERSE_WRAPS_MIN times or more, and more often than
they run on from a line that had room. *Origin:* new. *Why:* a glossary set with a hanging indent
has ragged turnover lines with room against the region's edge, and each entry's last line ends a
sentence: it passed the deliberate-line share and every line came out on its own. Verse turns a
line too long for its measure over to an indent; text wrapped to a measure wraps at one left. Where L1 had no room even against the region's edge, one such wrap is enough (when it outnumbers the run-ons with room).

**W-803 An entry ends on its turnover line.** *(New in WP-AN; S9 `softBreak`,
`outdentAfterTurnover`.)* L2 starts a new paragraph when L1 ends a sentence, sits right of L2 by
more than a hanging indent's tolerance and not at the first-line indent, and is a turnover (the
line above it ended no sentence and sat at L1's left or L2's); L2 is at the region's left, in
L1's size, and does not start in lower case. *Origin:* new. *Why:* in a glossary or a reference
list set with a hanging indent, an entry's last line can fill the measure, so neither (e) nor
W-38 found room for L2's first word, and the next entry ran on into it.

**W-804 A number is tied to the word after it.** *(New in WP-AN; S9 `wrapsAtMeasure`; changes
W-783.)* When L2 opens with a number and a word ("1,9 miliardi", "15 per cent"), W-783's test
measures the two words and the space after them, not the number alone (at L2's mean character
width). *Origin:* new. *Why:* typesetters keep a number and its unit on one line with a no-break
space, which the text layer often gives as a plain space; "con un calo di" had room for "1,9" but
not for "1,9 miliardi", and the sentence was cut there.

**W-805 Rows that overlap share a scan slot.** *(New in WP-AN; S5 `findCandidates`, `pageShape`;
changes W-17.)* W-17 looks at FURNITURE_SCAN_LINES slots at each page edge, where the second row
from the edge shares the edge row's slot when their heights overlap and their baselines are
SAME_BASELINE_EM (0.1) to SHARED_SLOT_EM (0.5) of the smaller size apart. Only the edge row's slot
is shared; rows on one baseline (a listing's line numbers beside its code) are pieces of one line
and share nothing; and the row that the sharing brings into the scan is looked at only when it is
a bare folio (digits or a roman numeral alone). A body line drawn as several rows, a table head
repeated at the top of each page of the table, and lines set solid stay out of the scan as before.
*(Changed in WP-HI.)* A bare folio set larger than the row it stands beside shares that row's slot,
on its baseline too: a page number larger than the web address next to it is a row of its own, the
third in a foot of two lines, and it was never looked at. Small numbers beside a row are a listing's.
*Origin:* new.
*Why:* a running head with a section number or date drawn a point off its baseline is two rows;
those two used up the scan, and the folio above them was never looked at. It stayed in the text
as a heading "5" over a margin note.

**W-806 A bold line that starts mid-sentence.** *(New in WP-AN; S9 `boundarySignal` (c); changes
W-36 (c).)* A change of weight against the paragraph's first line ends no segment when the
sentence wraps there (L1 ends no sentence and had no room, one size), nor once the paragraph has
taken a line in L2's weight (L1 is not the first line and is in L2's weight). *Origin:* new.
*Why:* an emphasis in bold that fills a whole line ("… réside plutôt dans" / "**les retards du
système …**") started a paragraph mid-sentence; and a bold lead-in ("**60 Quadratmeter**" /
"misst das Büro der" / "Bundestagspräsi-") was cut at its third line, where the weight differs
from the first line but not from the line above.

**W-807 A credit set between the columns.** *(New in WP-AN; S6 `regionsFor`, `betweenColumns`.)*
A line that spans the gutter with column text on both sides of it on its row (within
BESIDE_SPAN_EM) is read after the band's columns, in a region of its own; it parts no bands.
*Origin:* new. *Why:* a credit or caption under a picture or pull quote that straddles the gutter
cut both columns into bands there, and the left column's sentence was read across the top of the
right column.

**W-808 A dash or hyphen at a region's top.** *(New in WP-AN; S9 `describe`; changes W-745.)*
W-745 also takes a hyphen standing for a dash ("cercata – e trovata" / "- dagli …") when the line
above ends in a word, a figure or a comma, and at a region's first line it looks at the last body
line of the region read before. *Origin:* new. *Why:* a sentence that runs on into the next
column with an aside opened by a dash became a one-line list. A hyphen after "=" or other signs
(code, maths) is still a marker.

**W-809 W-783's measure is taken near L1.** *(New in WP-AN; S9 `wrapsAtMeasure`; changes
W-783.)* The segment's own measure is the widest of its lines at L1's left within
OWN_MEASURE_REACH lines of L1. *Origin:* new. *Why:* text set round a round picture wraps at a
measure that narrows line by line; the full lines far above set a measure every short line had
room against, and the sentence was cut ("At the" / "Northfield Institute").

**W-810 A numbered note with a hanging indent is no verse.** *(New in WP-AN; S9 `isVerse`,
`softBreak`; changes W-38.)* A segment whose first line has a numbered or lettered list marker
and whose other lines all start where the text after the marker starts is not verse; and W-38's
single line does not end such an entry's first line when it ends no sentence and the next line
starts at the text after the marker. *Origin:* new. *Why:* notes in a margin column, ragged with
room on every line, passed the verse test and came out one line to a line; they read as verse
only by chance before (a folio in the region changed the line count). A poem's numbered stanza
turns its lines over to an indent of its own. Nor is a segment that holds two or more of W-801's next bare note numbers.

**W-840 Outline sections on an early page of body text.** *(New in WP-AP; S14 `applyOutline`;
changes W-55.)* A candidate in a style the outline used counts as past the front matter on a
page under FRONT_MATTER_PAGES too, when that page carries body text and a heading the outline
matched comes before it. *Origin:* new. *Why:* a book chapter of a dozen pages bookmarks only its
title and last sections; its sections 1–6 sat on pages 2–5 and stayed heading-like, out of the
contents.

**W-841 A bare chapter word over a title in display type.** *(New in WP-AP; S10 `isLabel`,
`headingCandidate`; S14 `labelled`; changes W-42, W-44.)* A heading candidate whose text is a
chapter word alone ("Chapter", its number not printed) is a label. The paragraph below such a
label, every line in display type (DISPLAY_TYPE_RATIO), may run past HEADING_MAX_LINES; and the
nav names the pair by the title alone. *Origin:* new. *Why:* "Chapter" in bold 11 pt became the
chapter's heading and its title in 24 pt over four lines a paragraph, so the contents listed
"Chapter" for every chapter.

**W-842 Credit lines each open with a lead-in.** *(New in WP-AP; S9 `softBreak`, `leadIn`; S10
`headingCandidate`.)* Inside a segment, a line that opens with a lead-in (a capital word and up to
LEAD_IN_MAX_WORDS words in all, then a colon: "Satz:", "Umschlaggestaltung:"; only the first
word may hold a stop, as an abbreviation of up to ABBREVIATION_MAX_LETTERS letters: "Abb.:")
at the left of the line above starts a paragraph, when neither line has a list marker, both are
in one size and the line above ends in no broken word; and either the line above opens with a
lead-in too and is the segment's first line or under a line that opens with a lead-in, or it
had room and a lead-in opens the next line or the segment. A lead-in with nothing but figures
after it ("ISBN: 978-…") gives no all-caps heading cue. *Origin:* new. *Why:* an imprint page
set at another left than the book's margin passed no W-38 test (its frame left was the book's)
and, after W-802, its credits ran into one paragraph. A title running on ("Less Is" / "More:
Sparse …"), a sentence before a cue ("Linguística. In: …", "Vorwort zur Neuausgabe. In: …")
and a reference's "Disponível em: …" / "Acesso em: …" are no credits.

**W-843 An index entry's page numbers turned over.** *(New in WP-AP; S10 `indexTurnover`;
changes W-67.)* On an index page, a line in the entry's size just below it, not left of the
entry, continues the entry when the line above ends in a comma or dash and it opens with
figures; when the line above ends in a letter (a head word) and it is page numbers only; or when
the line above ends in a comma or dash and it opens with a roman numeral at a hanging indent. A
line of page numbers alone higher up (the next column's top) after an entry ending in a comma
continues it too. *Origin:* new. *Why:* W-67 kept each line a paragraph, so turnover numbers
("37, 42–43, 45") read as entries of their own.

**W-844 An index whose page-number lists run long.** *(New in WP-AP; S6 `indexColumn`, S10
`isIndexPage`; changes W-67.)* A line whose page-number list turns over (it ends in the list's
comma) counts as an index line for W-67's share in S6 and S10; a line of page numbers only
(each comma followed by a space, so a decimal such as a chart's tick label "80,0" is none)
counts as short however long it runs; and a paragraph in display type ending in no figure keeps
its heading test on an index page. *Origin:* new. *Why:* a two-column index of long lists failed
INDEX_COLUMN_SHARE, its columns woven row by row; and its title lost its heading once the page
was an index page. A chart's axis of decimal tick labels in a narrow region of its own once
made a page of prose an index page; the space after the comma tells the two apart.

**W-845 A bold numbered section head broken by hand.** *(New in WP-AP; S9 `sectionHead`;
changes W-38.)* A segment of at most HEADING_MAX_LINES lines, all bold and not smaller than the
body (SAME_SIZE_TOL), whose first line opens with a decimal section number ("2.2. La Teoría"), is
no verse. *Origin:* new. *Why:* "2.2. La Teoría Política y el Problema de la / Voluntad del
Pueblo" had room on its first line and read as two verse lines, no heading.

**W-846 A numbered section head of many short words.** *(New in WP-AP; S10
`headingCandidate`; changes W-42.)* A paragraph that passes W-845's test is bounded by
HEADING_MAX_LINES alone, not by HEADING_MAX_WORDS. *Origin:* new. *Why:* Spanish and Portuguese
section titles over three rows have 21–25 words ("de la", "y los"), and the section left the
contents.

**W-847 A contents title turned over onto a second row.** *(New in WP-AP; S16 `turnoverRows`;
changes W-102.)* A contents row with no page number, followed on its page by an entry at the same
left (SAME_LEFT_TOL), in the same size (SAME_SIZE_TOL), opening in a lower-case letter, is one
entry with it. *Origin:* new. *Why:* the first row became a parent item with no link and the
turnover its child ("… una interpretación de las" / "rebeldías acontecidas …").

*(Changed in WP-BF.)* The turnover may also hang further in than the row above it, in the same
size, bold and italic, as long as it opens in lower case. The row above must not be a label
(W-1141). A word broken by a hyphen at the row's end joins the next row with no space
("for-" / "mulas" → "for-mulas"); the hyphen stays, because it may be a real one. *Why:* titles
in a contents set with hanging turnovers ("… and" / "softer skills?") read as two entries at two
levels.

**W-848 Display type is no code.** *(New in WP-AP; S9 `buildParagraphs`; changes W-41.)* A line
in display type (DISPLAY_TYPE_RATIO times the body size or more) is never a mono line for W-41.
*Origin:* new. *Why:* a title in big capitals of a few letters a line passed W-59's fixed-pitch
test and came out as a code block on the title page.

**W-849 A title stacked in display capitals.** *(New in WP-AP; S14 `titleContinues`; changes
W-766.)* Two headings on one page, both all capitals with every line in display type, the first
ending in no stop, the second's first baseline less than twice the larger size below the first's
last, with LABEL_TITLE_MAX_WORDS words in all, are one title, whatever their sizes. *Origin:* new.
*Why:* "TEORIA" / "DOS ATOS" / "DE FALA" in three sizes became three headings at three levels.

**W-850 An index entry's words turned over.** *(New in WP-AP; S10 `indexTurnover`; changes
W-67, W-843.)* On an index page, a line in the entry's size just below it, at a hanging indent
(more than SAME_LEFT_TOL right of the entry), opening with a letter, continues the entry when
the line above ends in a letter and reaches within an em of its column's right edge (the
furthest right of the page's lines that start at the entry's left). *Origin:* new. *Why:* a long
entry ("desvios decorrentes da própria natureza arbitrária do sistema" / "de convenções da
escrita 186, 214, 331") came out as two entries once W-844 made its page an index page. A head
word over its sub-entries ends short of the column's edge, so its sub-entries stay apart.

**W-880 A capital set apart from its word.** *(New in WP-AR; S3 `attachDropcaps`; changes
W-107.)* Two more drop-cap shapes go back on their word. A sunk cap: a big capital whose em box
reaches above the first line beside it, with another beside line on its own baseline. A cap set
beside the rest of its word: a capital at least twice the size of the line beside it, at most
half an em from it, followed by that line's lower-case letters whose first letter is not the
capital ("C" + "hapter 1"). *Origin:* new. *Why:* a chapter's opening word lost its first letter
("hapter", "ummary") when the capital was drawn as a separate, larger run.

**W-881 A letter bled off the page's left edge.** *(New in WP-AR; extractor `edgeLetters`.)*
pdf.js leaves out a glyph whose origin lies left of the page's view box, though most of it shows
on the page. The page's text operators are replayed (matrix, font size, character and word
spacing, horizontal scale, rise); a dropped upright glyph that starts left of the view box,
ends right of it and lies within the page's height goes back on the kept item that follows it
on the same baseline within a quarter em. A glyph wholly off the page stays out. *Origin:* new.
*Why:* a typeset contents page read "umário" for "Sumário".

**W-882 A wholly bold paragraph keeps its bold look.** *(New in WP-AR; S14 `keepBoldLook`,
after W-111.)* S11 marks bold only where it differs from its paragraph, so a paragraph whose
runs are all bold in a font other than the body's lost its weight. It now takes the class
`heading-like` (bold). *Origin:* new. *Why:* an index's letter heads (N, O, P) read as body text.

*(Changed in WP-AS, W-901.)* Only a short paragraph keeps the look, and its class is `bold`.

**W-883 A bare number heading takes the title beside it.** *(New in WP-AR; S14 `besideTitles`,
after W-766's verse titles.)* A one-line heading of a number (1–3 digits or a Roman numeral,
with an optional stop or colon) takes as its title the block on its page whose first line sits
on its baseline, in its size (SAME_SIZE_TOL), right of it: a heading, a plain paragraph, or an
aside of one block. *Origin:* new. *Why:* a chapter's number became an h1 "7" and its title an
aside.

**W-884 A kicker word over a title.** *(New in WP-AR; S14 `displayTitle`, `mergeLabels`;
changes W-44, W-702.)* One lower-case word set larger over a title ("review", "briefing") is
that title's label, as a chapter word is; never over a title that opens with a number.
*Origin:* new. *Why:* contents entries and headings read "review" alone with the title as a
second entry.

**W-885 Verse room for a one-letter word.** *(New in WP-AR; S9 `hadVerseRoom`; changes W-34,
W-38.)* When the next line opens with a one-letter word, the room the line above needed to take
it is that word and the next one, not the one letter: a line that ends short of both is no
verse line. *Origin:* new. *Why:* justified prose whose lines turned over before "a" or "e" was
set as verse.

**W-886 A display line whose word spaces are lost.** *(New in WP-AR; S14 `respaceHeadings`.)*
A heading or one-line paragraph tracked so wide that every letter is its own word (at least
SPACED_MIN_LETTERS pieces of one to three letters, three quarters of them single), or closed up
into one word of at least CLOSED_MIN_LETTERS capitals the book uses at most once, is cut back
into the fewest words the book's own text uses (RESPACE_MAX_WORD letters at most; a common word
wins a tie). A line no such cut covers stays as it was. *Origin:* new. *Why:* chapter heads
read "I L P R O B L E M A" and "ILPRINCIPIODELMASSIMO".

**W-900 A band's running head is heading-length.** *(New in WP-AS; S5 `bandHeads`; changes
W-823.)* The lines W-823 would take from one band on one page are a running head only when there
are at most HEADING_MAX_LINES of them with at most HEADING_MAX_WORDS words together; longer
text on a repeated band stays the page's text. *Origin:* W-823. *Why:* a web page printed to PDF
carries its cookie notice (three lines of prose) on a band at the foot of every page; W-823 took
it as a running head and the words were lost from the book.

**W-901 A bold look is kept on short paragraphs only.** *(New in WP-AS; S14 `keepBoldLook`;
changes W-882.)* W-882 keeps a wholly bold paragraph bold only within a heading's length (at most
HEADING_MAX_LINES lines and HEADING_MAX_WORDS words); a longer one is written in plain type. The
kept look takes the class `bold`, not `heading-like`. *Origin:* W-882. *Why:* a book's standfirsts
(a "Background" paragraph of ten lines) came out wholly bold, heavy to read on e-ink; an index's
letter heads and a list of names stay bold.

**W-920 A sentence runs on past an outline target at the page top.** *(New in WP-AU; S12
`shouldJoin`; changes W-49.)* An outline target at the top of page N no longer blocks the join
when P stops mid-sentence (no sentence end) and N opens with a lower-case letter: a section never
starts that way, so the target marks the page (outlines that bookmark pages, or point at y 0
above a heading further down), not a new start. A capital or a finished sentence still stops at
the target. *Origin:* W-49. *Why:* books whose outline points at every page's top cut a paragraph
at most page breaks, each new piece opening mid-sentence in lower case.

**W-921 A page's first line beside a hung-out margin.** *(New in WP-AU; S12 `shouldJoin`; changes
W-47.)* N's first line continues P when it starts within SAME_LEFT_TOL left of the margin or
within 2 × SAME_LEFT_TOL right of it when the sentence visibly runs on (P ends mid-sentence and N
starts in lower case; otherwise SAME_LEFT_TOL, as before: a caption such as "FIGURE 6 …" set a
little in must not take P's last words). S7 sets the margin at the leftmost line of its modal
cluster (lines up to SAME_LEFT_TOL left of the mode), and optical margin alignment hangs a line
opening with "T", "W" or a quote out by a point or more, so a plain line sits up to
SAME_LEFT_TOL right of the mode. *Origin:* W-47. *Why:* a book set with optical margins had its
margin 1.52 pt left of its plain lines, over the old 1.5 pt test: paragraphs split at page breaks.

**W-922 Headings are set ragged.** *(New in WP-AU; S18 stylesheet; changes W-106.)* Headings and
`.heading-like` text get `text-align: left`, ahead of `.center` and `.right` so a centred or
right-set heading keeps its alignment. *Origin:* W-106 (as for verse lines). *Why:* readers
justify by default, and a heading of two or three lines was stretched across the screen ("DE
EXCLUSÃO: ORTOGRAFIA E" with wide gaps between its words).

**W-923 A numbered head and its subtitle after a colon.** *(New in WP-AU; S14 `numberedRunIns`;
changes W-138.)* A paragraph W-138 would cut after its numbered head's colon stays whole and
becomes the heading when the text after the colon is set in the head's own style (bold or
italic), and the whole is within HEADING_MAX_WORDS words and HEADING_MAX_LINES lines: "2.2 The
state of monitoring: where we stand" is a title and its subtitle, not a run-in head over a
paragraph. *Origin:* W-138. *Why:* numbered section heads with a subtitle came out as a heading
ending in a colon over a one-line bold paragraph.

**W-924 Items after an invisible format-mark glyph.** *(New in WP-AU; extraction, `formMarkLag`.)*
pdf.js skips a glyph whose Unicode is an invisible format mark (\p{Cf}: a zero width space, a soft
hyphen) without moving its pen, though the glyph has a width. Following the operator list's text
state as pdf.js does, the advance lost is carried until the next line move (BT, Tm, Td, TD, T*),
and each text item that starts at a later glyph of the line (same start, same first letter) is
moved right by it; a space item pdf.js added at such an item's old end moves with it (else the
word space before the next word, placed after a line move, is lost: "EffectsAchieved"). A soft
hyphen drawn with a width between two letters or digits is a visible hyphen ("SNB-Leitzins",
"US-Zöllen"): the item after it
starts at the hyphen with "-" before its text, and a space pdf.js put into the gap the hyphen
left is emptied.
*Origin:* new. *Why:* fonts that map their space glyph to U+200B (in an empty
marked-content span) set each word after a space one space too far left, onto the word before:
"SeriousIllness", "SignificantEthical" in headings and body text.

*(Changed in WP-BP.)* A glyph W-1181 reads from its name counts as that text: an item that now
starts with it is matched by the name's first letter. One pdf.js left out as a mark still loses
its advance but is a letter, not a hyphen (W-1102 does not fire on it): when it starts a word
(at the line's start or after white space), the item that now starts with its text starts where
it is drawn and is as wide as all its glyphs; after a letter, the item that holds it (inside, or
at its end) is widened by its advance. W-760 and W-881 read such glyphs by their names too.

**W-960 A sentence runs on into a capital.** *(New in WP-AW; S12 `shouldJoin`, `capitalRunsOn`;
changes W-640, W-920, W-921.)* Where W-640 (past a block set apart), W-920 (past an outline target
at the page top) and W-921 (a first line beside a hung-out margin) asked for N to open in lower
case, N may also open with a capital, a number or a
quote (a name, "I", a year, a quotation) when all of these hold: P stops in a letter or a comma
(no sentence end, colon or closing bracket); the book (or page) indents its paragraphs and N's
first line is set flush, not at the indent; N is in P's type size (SAME_SIZE_TOL); and N does not
open with a numbered head or a label and its number ("2.1 Methods", "Figure 3", "Abb.: 5").
N does not open with a drop cap, and past blocks set apart (W-640) none of them is set larger than
the body (a title, a heading, a pull quote): a new chapter or article may open there.
Capitals alone are no evidence: with no indent in the book a capital at an outline target still
stops there, and a capital set a little in keeps W-47's SAME_LEFT_TOL. *Origin:* W-640, W-920.
*Why:* sentences broken over a page top, a figure or a note at a name ("Gayatri Spivak (1988), /
Deniz Kandiyoti", "am Ende der / Grundschulzeit", "l'Arthur of the / Welsh") were cut into two
paragraphs, the second opening mid-sentence.

**W-961 Ragged prose broken a word early.** *(New in WP-AW; S9 `isVerse`, `hadRaggedRoom`; changes
W-38, W-744.)* Where a sentence runs on into L2 (W-740's test), L1 had room for L2 (a deliberate
break) only when L2's first two words (with the space after them and FIT_SLACK_EM) would have
fitted, measured as W-744 does against the segment's own widest line; one word is not enough.
Only between lines at one left, in prose set to a measure: the segment's widest line spans
FULL_LINE_FRACTION of its column and its lines carry FLOAT_PROSE_MIN_WORDS words on average (a
stanza of short phrases keeps W-744's one word). Unspaced scripts and lines set in tab columns (a
term and its meaning) keep W-34's one word. *Origin:* W-744. *Why:* a ragged-right composer evens
its rag by breaking a line up to one word early, so each prose line that ran on had room for the
next word: report text, guide pages and short paragraphs cut by a page or a quote were set as
verse, one line to a line.

**W-962 A capital after an open line, in prose that runs on.** *(New in WP-AW; S9 `isVerse`,
`capitalOnto`; changes W-38, W-802.)* In a segment set to a measure (as W-961) where some sentence
runs on, between two lines at one left, into a line that opens with a lower-case word, a line that stops in a letter or a comma followed by a line that opens with a capital, a
number or a quote (not a numbered head, an item, a scene break, a contents entry or a size
change), at the same left, is also a run-on: it is measured by W-961 and counts towards W-802's wraps, not as a
deliberate short line. A poem that capitalises every line has no lower-case run-on, so its lines
keep W-38's reading, and so do centred lines (a byline over its address). *Origin:* W-38. *Why:* prose with names and numbers at line starts ("the
help of / Mary Smith", "in / 2019") read those breaks as deliberate and was set as verse.

**W-963 Room only at sentence ends is no verse.** *(New in WP-AW; S9 `isVerse`; changes W-38.)* A
segment set to a measure (as W-961) that wraps at its left at least once (W-802) and whose deliberate breaks all follow a line
that ends a sentence (W-35) is prose: verse breaks lines in mid-sentence too, and a verse line that
runs on turns over to an indent. *Origin:* W-802. *Why:* short prose segments (a licence notice, a
note and its source line, a paragraph cut by a page) with one sentence ending short of the edge
reached VERSE_DELIBERATE_FRACTION and were set as verse.

**W-964 A line in an unspaced script keeps verse.** *(New in WP-AW; S9 `isVerse`; narrows W-961,
W-962, W-963.)* A segment with any line holding letters of an unspaced script (Han, kana, Thai and
the like: `UNSPACED_CHAR`) is never "prose set to a measure", so W-961, W-962 and W-963 leave it
to W-38. Such a line carries no count of words to read a measure or a rag from. *Origin:* W-961.
*Why:* a Chinese poem set line by line over its pinyin reading lost its verse block: the pinyin
lines filled the measure and ran on into each other, so the stanza was read as ragged prose.

**W-965 An item under its parent keeps its line.** *(New in WP-AW; S9 `hadRaggedRoom`; narrows
W-961.)* A line that opens with a short item label (a letter, up to three digits, or a letter and
up to three digits, then "." or ")" and a space: "a. ", "v1. ", "12) ") is no ragged run-on: W-961's
two words of room fall back to W-34's one word. A sub-item opens a new line whatever room the line
above had. *Origin:* W-961. *Why:* sub-items set under a lettered item ("a. …," then "v1. …,",
"v2. …,") ran into one list entry.

**W-966 A gloss under its line keeps its line.** *(New in WP-AW; S9 `hadRaggedRoom`; narrows W-961.)*
Where at least three of L2's word starts after its first, and more than half of them, sit within
SAME_LEFT_TOL of a word start of L1, L2 is set in L1's columns (an interlinear gloss, a word-by-word
translation) and W-961 falls back to W-34's one word. *Origin:* W-961. *Why:* a linguistic example
over its gloss and translation was read as ragged prose and its three lines ran into one paragraph.

**W-887 A chapter's long or two-line running head.** *(New in WP-AR; S5; changes W-19's slot
extension.)* A line in a confirmed running-head slot that itself repeats within the window
(RUNNING_HEAD_MIN_REPEAT pages in RUNNING_HEAD_MIN_WINDOW) needs no RUNNING_HEAD_MAX_WORDS
limit, and a top-edge line that repeats within the window and wraps into a running head just
below it (its size and font, within HEAD_WRAP_GAP) is that head's first line. *Origin:* new.
*Why:* an edited volume's odd pages carry each chapter's long title; it was left in the body
on every page.

**W-127 Trailing scripts.** *(New in X4 round; extractor, after W-119, before S1.)* Some PDFs
report a variable and its subscript as one item in one size ("In" for I with subscript n), while
the subscript's glyphs are drawn smaller and lowered. Split such an item (2–8 letters or digits,
a letter first, left to right) into its first character and a script:
- **space after:** the next item is a space in the item's font, between 0.4 and 0.85 of its size,
  its baseline 0.08–0.6 em away, starting inside the item's reported extent (past 0.3 of it).
  With k the size ratio, base + rest = width and base + k·rest = where the space starts; the
  script takes the space's size and baseline;
- **tucked:** with nothing after it in the script's size, the next item, in another font on the
  same baseline (within 0.05 em), starts 0.04–0.6 em inside the reported extent (2–5
  characters). The script is `SCRIPT_RATIO` (0.7) of the size, dropped `SCRIPT_DROP` (0.15) em;
- **back to full size:** an item in the script's size whose later words were drawn at full size
  ("dc and" after "I"), followed by a full-size space of its font on the offset baseline after
  its end: the first word stays the script, the rest takes the space's size and baseline.
Either way the base must be 0.2–1.2 em wide and the script 0.1–0.8 em per character, or nothing
is split. Elsewhere on the page the same variable (same font and text, e.g. at a line's end
where nothing shows the change) is split in the same proportions. S3 then sees a subscript
(W-12), and the word space after the variable is kept.
*(Changed in WP-HX:)* the tucked case leaves letters of a word alone: the first letter and a later one both
carry an accent ("alimenta", "çã", "o", where a font of its own draws the accented letters). One accent is
not enough, as a variable or its index can have one. An item whose letters W-2125 found set apart is never
split: its last letter gap reaches into the next item, and its blanks kept it out before.
*Origin:* new. *Why:* in a journal paper "<i>In</i>is the effective current" lost both the
subscript and the space; "I1", "vpcc", "vf", "Li", "Cf" and "Idc" likewise.

**W-1710 Scripts painted in the same font.** *(New in WP-FO, extractor.)*
After W-127, a short item may still join a variable to its smaller index or a
digit to a larger operator. Split only where two consecutive horizontal draws
in the same font spell the whole item. The first size and baseline must match
the item, as must the first x when known. The second x must divide the item
into plausible widths. Require a size ratio between 0.4 and 0.85 and a baseline
shift between 0.08 and 0.6 of the larger em. Keep the second draw’s measured
position and scale and the original right edge. This gives S3 the geometry to
distinguish a raised power from a lowered index.

**W-1785 A script joined to the words after it.** *(New in WP-GD, extractor, after W-1710.)*
pdf.js can join a script to the full-size text drawn after it in the same font, as one item
at the script's size and on its baseline: "k" then an item "inc) consisting of a weak …" set as
a subscript, so the whole line's words became the index. Where two consecutive horizontal draws
in the same font show it (a short first draw of at most 8 characters without spaces, a second
one larger by a ratio between 0.4 and 0.85 and on a baseline shifted by 0.08 to 0.6 of its em)
and the item starts with the first draw's text followed by the second's, the first draw stays
the script and the rest of the item takes the second draw's size, baseline and position, up to
the item's own right edge. *Origin:* new. *Why:* papers set a variable's index in the body
font, and lines of prose came out as subscripts. *Could go wrong:* an item that spells the two
draws by chance at the same place; the first draw's size, baseline and position must match the
item. Real scripts that hold words ("max", "inc") stay scripts: only what is drawn back at full
size moves.
*(Changed in WP-GN)* The texts are compared without their spaces: a draw's word spaces may be
moves between its glyphs, not glyphs ("whenthetransmural" for the item's "when the transmural"),
and an index "0" before a whole line of prose stayed a subscript holding the line, which S9 then
set apart from its sentence.

**W-2181 A sign drawn larger than the words after it.** *(New in WP-ID, extractor
`splitScriptHeads`, after W-1785.)* Some fonts draw "®", "™", "©" or "℠" small in their square, so a
page sets the sign larger than its words ("®" at 13 pt before words at 7). pdf.js joins it with the
words after it as one item at the sign's size, and the line then looked like a heading. Where the
sign, up to three times larger, is drawn right before those words, the whole item takes the words'
size and baseline.

**W-1786 A dash belongs to what follows it.** *(New in WP-GD, extractor, after W-1785.)* A
lone dash, hyphen or minus item, no larger than the item right after it (within `DASH_SAME`)
and within `DASH_REACH` of that item's size from its start and its baseline, takes that item's
size and baseline. *Origin:* new. *Why:* producers draw a range dash or an exponent's minus as
a hyphen squashed or stretched by its matrix: its size and baseline are no letter's, so a range
"20–26" came out with a raised dash and "s⁻¹" as a raised minus holding a lowered one.
*Could go wrong:* a dash meant to stand apart from a script right after it; a body-size minus
before a smaller index is left alone, since it is larger than the index.

**W-120 Bundled CMaps and standard fonts.** *(New in language round; extractor.)* pdf.js needs
its CMaps for CID fonts with predefined encodings (Adobe-GB1, Adobe-Japan1…) and its standard
font data for unembedded base-14 fonts. The extractor loads them by default, on demand, from the
pdfjs-dist package: from disk in Node, and as bundled asset URLs in the browser, so a bundler
ships them as separate files fetched only when a PDF needs one. A caller's `cMapUrl` or
`standardFontDataUrl` overrides this. *Why:* without CMaps a GB1-encoded Chinese PDF has no text
and gives up; the files are in the dependency we already ship.

### S3 Lines (per page, raw-item entry only)

**W-1640 Group a differential denominator.** *(New in WP-EW, S3.)* A derivative
whose numerator is a differential sign and denominator is the same sign and
a variable needs brackets around the denominator when linearized. Keep each
term's scripts inside its brackets. Match the paired sign to avoid treating an
ordinary multi-letter name as a product.

**W-1641 A fraction ending in a spaced digit.** *(New in WP-EW, S3.)*
When a single digit has trailing blank space, measure its share of the run
against the fraction bar. Otherwise the blank can leave a final digit outside
the denominator. Keep the entire measured run for placement.

**W-11 Grouping runs into lines.** Runs belong to the same line when:
- their baselines differ by less than `BASELINE_TOL` × the smaller size; or
- their vertical spans overlap by more than `ROW_OVERLAP` of the smaller height.

*(Changed in integration.)* A run that is at least `GUTTER_MIN_EM` × the larger size away from
every run of a line joins it by baseline only when the baselines differ by less than
`BASELINE_TOL_ACROSS_GAP` × the smaller size. Two columns whose lines are set a few points apart are otherwise read as one row,
and a superscript then attaches to the wrong column.

*(Changed in paper round.)* A small run of at least `SMALL_LINE_MIN_CHARS` characters is a line
of small type (a footnote in the next column, a caption), not a super- or subscript. It joins a
full-size line only on the same baseline (within `BASELINE_TOL_ACROSS_GAP` × the smaller size)
and less than a word space (the larger size) from one of its runs, as small capitals do.

Cluster runs by baseline first, then attach small runs (super and subscripts) to the cluster
they overlap most. Inside a line, order runs by x, or by reverse x for RTL (W-13). Do not chain
pairwise comparisons. Never merge across a tab gap yet; S6 decides whether a tab gap is a column
gutter. *Why:* clustering avoids the trouble a pairwise comparator has with superscripts, and
sorting by position avoids relying on drawing order.

*(Changed in language round.)* Two runs over the same x are still one line when the later one is
one or two CJK punctuation marks on the same baseline (within 0.05 × size): CJK fonts set "。』"
in half cells, drawn over the end of the character before.

*(Changed in X4 round.)* They are also one line when the later run is on the same baseline
(within 0.05 × size) and starts past the middle of the run it overlaps: it carries on from that
run, whose width the PDF overstated ("GLLCL" with its subscript measured at full size, drawn
over the "(s)" after it). Splitting them made a second line on the same row, which S9 read as a
list item "(s)".

*(Changed in X4 round, fourth pass.)* The small runs no full-size line takes (a page's
footnotes, set smaller than the body) are grouped the same way among themselves: the most
common of their sizes is their reference, runs at least `SUPSUB_SIZE_RATIO` of it are clustered
by baseline first, and the smaller ones attach by overlap (up to three such passes). Clustered
all together by baseline, an exponent over a footnote line ("(1 − ∆ + ε∆²)⁻¹", "T²") made a line
of its own, which came out as stray paragraphs ("2 −1") or a sliver picture.

*(Changed in WP-M.)* **Hanging signs.** TeX's big operators and big delimiters hang from their
baseline: the run's box lies (more than `HANG_MIN_BELOW` of its height) below its baseline, and
the baseline sits up to an em over the row's. A run of at most `HANG_MAX_CHARS` such characters
(∑ ∏ ∫ ⋃ ( ) [ ] { } | ‖ √ and the bracket pieces, or a maths-font P–Z, the cmex text and
display ∑ ∏ ∫ unmapped) is taken out before clustering. It joins the row it is drawn across:
the nearest row across (within `ATTACH_REACH_EM`), whose local axis (`AXIS_EM` over the local
reference baseline) lies `HANG_AXIS_MIN_EM`–`HANG_AXIS_MAX_EM` of the sign's size under the
sign's baseline (its top). In the row, the sign's ink is taken to reach as far under the axis as
it reaches over it, so the limits set under an integral overlap the row. A hanging sign is
never marked sup or sub (W-12). *Why:* clustered by baseline, a text-style ∑ in a sentence made
a line of its own ("P") and split the row at a tab: display-text in 41 dev files.

*(Changed in WP-M.)* **Local rows.** A small run attaches by overlap against the cluster's runs
within `ATTACH_REACH_EM` of it, and its reference baseline, not the whole cluster's box. *Why:*
two columns set close together (a conference template with a 12 pt gutter) can be one cluster; its union box made
a subscript in one column attach to a row of the other ("kD∗ē2…", 25465).

*(Changed in WP-M.)* **Accents ending a run.** A run that ends in a spacing accent ("(˜") and
the letter drawn under it ("x") stay on one line however they overlap, as a lone accent did.
*Why:* "ϕ(˜x)" split its line in two, and the paragraph after it (14 split sentences in
a preprint, which then gave up on W-84).

*(Changed in WP-M.)* **Brace pieces.** A hanging run of private-use characters (a glyph with no
Unicode value: the pieces of a big cases brace) is a hanging sign too. *Why:* the brace's top
piece hangs from a baseline 3 pt under the heading over the display, so by baseline it joined
the heading ("Example 3.4.?The …", the reader showing "?" for it), and the display under it
lost its left edge and came out as text with its fractions flattened (a preprint).

*(Changed in WP-M.)* **Unmapped signs.** A hanging P–Z in a maths font that joins a row reads
as the sign the extension font draws there (P ∑, Q ∏, R ∫, S ⋃, T ⋂, U ⨄, V ⋀, W ⋁; display
X ∑, Y ∏, Z ∫). *Why:* once it joined the sentence, a text-style sum read as a capital
("Pnf i=1 Φ(ki)" in a preprint), and the display-text check, which looks for a lone
operator, no longer saw it.

*(Changed in WP-M.)* **Negated signs.** TeX's `\not` is a zero-width slash (U+0338) drawn over
the sign after it, so the layer reads "x̸ = y": the slash on the letter before and the sign
apart. A slash followed (in its run, or as the next run starts) by =, <, >, ∈, ∋, ≤, ≥, ≡, ∼,
≈, ≃, ≅, ⊂, ⊃, ⊆, ⊇, ∃, |, ∥ or → is that sign's negation ("x ≠ y", "0 ∉ A"). *Why:* readers
drew the slash over the letter ("0⁄= v").

**W-1769 Note marks as large as the page's text.** *(New in WP-GC; S3 `raisedMarks`, W-11.)* Over
an abstract in small type, the marks after the authors' names are as large as the page's own size,
so W-11 took them for a row of text over the names. A run of digits and note signs only is small
type when it touches the end of a word (`MARK_TOUCH_EM`), is smaller than it by
`SUPSUB_SIZE_RATIO`, and is raised by less than `MARK_RISE_EM` of its size. The word ends in two
letters and is in no maths font: a letter alone ("x²") may stand in a displayed formula, whose other exponents keep rows of
their own, and taking the digits alone out of those rows broke the formula up. A word read right to
left has its mark at its left, so a mark touching its right side is the word before's, and W-11 keeps
it as it did. A mark set up to an em off its word is not taken, and nor is then any mark of its row:
the hole it left would split the line. *Could go wrong:*
the same run at the end of a word is a raised figure in any book; letters are never taken.

**W-1860 A long list of note numbers is a superscript.** *(New in WP-GN; S3 `bestOverlap`, W-11.)*
A small run of twelve or more characters is a line of small type (W-11) unless it shares a row's
baseline. A list of note numbers ("7,14,29,30,35") is that long too: raised over the end of a line, it
was set as a line of its own and then joined the row above it as a subscript, so the numbers moved to
the end of the line before, ahead of the words they follow. A small run of digits and list signs only
(commas, dashes, brackets), raised by at least `NOTE_RAISE_MIN_EM` and at most one em of the row's
size, that starts within `NOTE_TOUCH_EM` of the end of a larger run on the row's baseline, is taken
as a script of that row. Such a list never sets its line's baseline or size (W-12) either: where a
wide space cuts a short piece off the line ("67.8%)" and its list), the list has the most characters,
and the words became its subscripts and a paragraph of small type. *Could go wrong:* a column of small figures set just after a line's end
(a table's) joins that line; it must touch a run's end and be raised over it.

**W-2063 A label over a title in huge type is a line of its own.** *(New in WP-HN; S3 `labelOver`,
W-11.)* On a page of a few words in very different sizes ("PART 1" over "Overview") the title's em box
reaches the label, which is small beside it, and the label became the title's superscript. A small run
with a word of three letters, raised by at least `LABEL_RAISE_EM` of the title's size and standing
wholly over one run of it, now stays out of its row. A superscript stands lower, and after the end of
its base. *Why:* the divider page lost its title from the contents, and every heading under it moved
up a level; a running head hidden in the file, read with the page's text, had kept it from showing.
*Could go wrong:* a word set over a letter as an accent would be a line of its own; none is known.

**W-12 Superscript and subscript marking.** The line's **reference baseline** is the baseline
carrying the most characters. Mark a run as:
- **superscript** if it is smaller than the reference size by at least `SUPSUB_SIZE_RATIO` *or*
  raised by at least `SUP_RAISE_EM`, and raised by more than `SUPSUB_MIN_SHIFT_EM`;
- **subscript** if the same holds but the run is lowered.

Compare against the line's reference baseline, not its first character, so a line that starts
with a marker is still caught, and detect subscript too. *Why:* footnote markers (W-72) and chemical or
ordinal text depend on this.

*(Changed in X4 round, fourth pass.)* When the reference baseline holds at most 4 characters
and a letter run on another baseline is larger by at least the script ratio (its size ×
`SUPSUB_SIZE_RATIO` ≥ the reference size), the largest such run is the reference instead: in a
short piece (a table cell's "V_gg", "C_dc") the subscript can carry more letters than its
symbol, and the symbol came out as a superscript of its own subscript.

*(Changed in language round.)* A run whose letters are in a joined script (Hebrew, Arabic and its
presentation forms, the Indic scripts U+0900–0DFF) or that is only combining marks is never
superscript or subscript, whatever its baseline. Digits may still be. *Why:* Arabic dots and
Devanagari vowel signs are often drawn as separate raised or lowered glyphs, and came out as
`<sub>` and `<sup>`.

*(Changed in check round.)* **Stacked scripts:** in a run of scripts where a subscript and a
superscript overlap across (𝑾 with "𝑘−1" below and "−1" above), the subscripts come first and
then the superscripts, each in x order: "W_{k−1}^{−1}", not the interleaved "W_k−−11".
**Accents over a symbol:** a spacing accent (˜ ˆ ¯ ˙ ¨ ´ ` ˇ ˘) drawn over the letter or digit
after (or just before) it on the same baseline becomes that letter's combining mark ("𝑩̃",
from \tilde{B}), and W-11 keeps the accent and its letter on one line however the two overlap
(measured against each run's own baseline, not the row's, which the other column may set).
The maths-letter mapping (W-123) keeps a combining mark inside its letter's markup. *Why:* the
tilde was a word of its own and wrapped away from its B, and W_{k−1}^{−1} read "W_k−−11".

*(Changed in WP-EF.)* **W-1520 Operators in stacked scripts.** W-12 also accepts transpose,
perpendicular and parallel signs, stars, daggers, circles, diamonds, bullets, products, plus-minus
signs, slashes, colons and square brackets in the indices. For these extra symbols, the first
lower run and the first upper run must overlap horizontally and the group must have no word
gaps between runs. Check W-08 gaps on each level separately too. A wide upper index can
hide a space in the lower one when measuring from the edge of the whole stack. On each
level the runs must agree within W-11’s baseline tolerance. A sign on another line may overlap
an index without belonging to it. Read each level in horizontal order, lower first.
Otherwise an operator from one level can interrupt the other, as in “B_k^⊤_{+1}” for “B_{k+1}^⊤”. A large
delimiter drawn in pieces might look like an index, so its pieces stay excluded. Overlap
between runs on just one level is insufficient to move an adjacent script.

*(Changed in WP-BM.)* **Accents raised over a tall letter.** TeX raises an accent over a letter
taller than the x-height (\tilde{Q}, \hat{A}, \bar{X}, \tilde{k}) by the difference, so the
accent's baseline sits up to the letter's height over the letter's, and the same-baseline test
above never held. A lone spacing accent whose baseline lies inside the box of a full-size letter
it covers by over half (no higher than the letter's top, no lower than its baseline) is taken
out before W-11 clusters by baseline and put in that letter's row afterwards (the lowest such
letter). Such an accent is never marked sup or sub; the "accents over a symbol" rule then makes
it the letter's combining mark, and the letter's scripts follow it, stacked ones subscript first.
A gap measured from the accent's end to the next run is measured again from the letter's when
the letter reaches further ("Q̃" then its subscript, no space). *Why:* clustered by baseline,
the accent took the words before it and its letter's subscript into one cluster, and the letter
could not join it (two runs over the same x), so it started a second line on the same row: the
sentence split in two ("under these conditions, ˜ t" then "Q admits …"), with the accent as a
superscript. 17 such breaks in one conference paper; none after.

*(Changed in WP-BO.)* **Indices that outnumber their symbols.** When a letter run on another
baseline is larger by the script ratio and none of the runs on the reference baseline starts a
word (each follows the run before it with no space, and none is the line's first run), that
larger run is the reference, however many characters the smaller runs carry. Such runs are the
scripts of the symbols around them ("q_{t,i} = q_{t,i}T_t" set on a line of its own, where the
indices hold more letters than the symbols). *Why:* the line read the indices as its text and
the symbols as neither, so a whole line of maths came out with no scripts. About 80 such lines
in 30 maths-heavy dev, wide and scoreboard files. A small line with a large symbol in it is
untouched: its words start after spaces.

**W-13 Right-to-left lines.** When a line is mostly RTL characters, reorder its runs from visual
to logical order. Never split a line because the direction changes.

**W-122 Right-to-left books.** *(New in language round; S9 and S18.)*
- **S9:** a region where most lines are right-to-left (W-13) is laid out as a mirror image: its
  lines are reflected about the region's centre, the W-29 frame is measured on the mirrored lines
  (left margin, right edge, an indent that at least two lines share within 0.5…4 B of the margin,
  the justified test), paragraphs are built as for left-to-right text, and the lines then go back
  to their real positions. "Right-aligned" (W-39) is not emitted for such a region: right is its
  start.
- **S18:** when the book's language (W-100) is Arabic, Hebrew, Persian, Urdu, Pashto, Yiddish,
  Dhivehi, Sindhi, Uyghur or Sorani, every XHTML document's `<html>` and `<body>` carry
  `dir="rtl"`, and the OPF spine has `page-progression-direction="rtl"`.

*Origin:* new. *Why:* in right-to-left text the paragraph indent and the ragged short last line
are on the other side, so W-34 and W-36 read every line as a paragraph end; and readers need
`dir` to lay out lines and pages from the right.

**W-142 Right-to-left glyph units.** *(New in WP-L2; extraction, `src/script/glyph-units.ts`.)*
pdf.js joins a chunk's glyph strings and reverses its right-to-left runs character by
character, so a glyph that stands for two or more letters (lam-alef, lam-meem, "في", mapped by
the font in reading order) comes out with its letters swapped ("اإلقليمي" for "الإقليمي",
"املتاحة" for "المتاحة"). When a page draws such a glyph, each right-to-left item is matched
against the page's glyph strings from the operator list (its visual text, white space left out,
found whole-glyph-aligned), and pdf.js's own bidi step (a port in `src/script/bidi.ts`) is run
again with each glyph as one unit. An item is changed only when pdf.js's bidi on its characters
gives back exactly pdf.js's text and the match is exact; otherwise it stays as pdf.js gave it.
*Origin:* new. *Why:* most Arabic PDFs made by office software map ligature glyphs this way;
every article before a hamzated alef and most lam-meem words came out misspelt.

**W-143 Script profiles.** *(New in WP-L2; `src/script/`, called from S2 and S18.)* What
differs between writing systems is chosen per run or block from the Unicode script of its
letters, never by guessing a language: one profile per script (Latin, the default, changes
nothing; Cyrillic, Arabic, Hebrew, Devanagari, Bengali, Tamil, Thai, Hangul, kana, Han) with
its direction, its usual language tag and the languages written in it, and a `normalise` step
run in S2's character cleanup. Arabic turns presentation forms (U+FB50–FDF9, FE70–FEFC: shaped
letters and lam-alef ligatures) into base letters by NFKC, keeping the honorifics and basmala
(U+FDFA–FDFD) as they are; Hebrew does the same for its presentation forms (U+FB1D–FB4F). Text
with nothing past Latin Extended-B skips the profiles. *Origin:* new. *Why:* search, line
breaking and readers' shaping need base letters; presentation forms show unshaped on some
devices.

**W-144 Block language and direction.** *(New in WP-L2; S18, `blockMarkup` in
`src/script/registry.ts`.)* A paragraph or heading whose dominant script is not the script of
the book's language takes its script's language (`lang`, none for Latin and Cyrillic) and, when
that script runs the other way, `dir` ("an English note in an Arabic report" gets
`dir="ltr"`). Han in a Japanese or Korean book counts as the book's script. *Origin:* new.
*Why:* readers pick fonts, hyphenation and line direction from these attributes.

**W-145 Language from the script.** *(New in WP-L2; S16 and metadata.)* Bengali and Tamil
text set the book's language to `bn` and `ta`, as Devanagari sets `hi` (W-100). A PDF's own
language tag is kept when it names a language written in the detected language's non-Latin
script ("fa" or "ur" over text S16 calls Arabic). *Origin:* new. *Why:* Tamil reports declared
"en-IN"; Persian and Urdu books were labelled Arabic.

**W-146 Left-to-right runs in a right-to-left row.** *(New in WP-L2; S3.)* In a row read
right to left (W-13), a stretch of runs with left-to-right letters or digits (and neutral runs
between two of them) is put back in left-to-right order, each run keeping its gap: "Harbour Bank
2019" drawn as three runs no longer comes out "2019 Bank Harbour". A kashida (U+0640) counts as a
right-to-left letter, as in Unicode, so the numbers on its two sides keep the row's order: "(7 ـ 5)"
no longer shows as "(5 ـ 7)". *Origin:* new. *Why:* Latin names, citations and number ranges inside
Arabic and Hebrew text.
*(Changed in WP-GS.)* Only a stretch with a letter in it is turned round; numbers alone follow W-1914.

**W-1914 Numbers and lone signs in a right-to-left row.** *(New in WP-GS; S3,
`src/script/number-order.ts`.)* A reader sets the text with the Unicode bidirectional algorithm, so
what is stored must be what the algorithm turns back into the printed order. "156–135" on paper,
read from the right, is stored "135–156"; ".)" to the left of a year is ").". A number stays whole
across the signs the algorithm joins: a point, comma (the Arabic one too), colon or slash between two
digits, whatever digits the script uses, and in Hebrew
also a hyphen, a plus, and a percent or money sign beside it; after an Arabic letter those turn round too. An item of the
text layer with a few right-to-left letters among more signs, which pdf.js reads left to right ("ד(י),"),
is put right as well. Beside a left-to-right word W-146 decides. A number with its full stop or bracket after it
("12.") stays, and a bracket pair that already reads as one keeps its shapes. A font can also map
each bracket to its shape: read from the right, "[9]" is then "]9[". Such a pair, tight on its inner sides, is turned
round; "a) b (c" and an open interval "]0,1[" stay. A bracket whose partner is on another line is
told by its spaces: ")" after a space and tight before a word opens, "(" tight after a word and before a space
or a stop closes. A number drawn in touching pieces of one size ("202", "4")
is put together first, and each letter keeps the size, height and link of the piece it is printed in (a raised
"[12]" after a full stop stays raised, the stop does not). The parts of a row between tabs are read apart, and where a part has no right-to-left letter
its figures keep the order they are printed in (".79", "-5.87"); in a table such a cell is written with
`dir="ltr"`, or a reader would show "79.". A note's raised number after a year ("2017.^27") is written with
`dir="rtl"`, or a reader would join the two from the left; a power ("10^2") is not. *Why:* page ranges, years and
dates in Hebrew and Arabic books showed turned round, and closing brackets stood after the full stop.

**W-1915 Right-to-left words after an invisible mark.** *(New in WP-GS; extends W-924; `formMarkLag`.)* An
item is moved by the advance pdf.js lost only when its first letter is the one drawn there. A
right-to-left item is drawn from its end, often in letter forms its text no longer has, so its place
alone tells it. *Why:* only words that start and end in the same letter were moved, onto the word beside
them, and the space between the two was lost ("التعليميغطي" for "التعليم يغطي").

**W-1918 Notes of a right-to-left page.** *(New in WP-GS; extends W-71, W-74 and W-668; S15 `lineStarts`.)*
In a note zone whose lines are mostly right to left, a line's start is measured from the right edge; a line in another
script there starts at whichever edge is nearer. *Why:* every short line looked indented, so a short note ran on from
the note above it, and a note's last line became a paragraph.

**W-155 Right-to-left table cells.** *(New in WP-L3; S16, `cellLines` and `tableGrid` in
`s16-tables.ts`. W-153 and W-154 are left for the figures round.)* In a table whose lettered
runs are mostly right to left, a cell's runs are read in their line's reading order (W-13, W-146)
instead of left to right, a run split at word gaps is cut from its right edge, and each row's
cells are written first column = the PDF's rightmost. *Origin:* new. *Why:* Hebrew and Arabic
table cells came out with their words reversed ("ירטאיכיס פ ףגא" for "אגף פסיכיאטרי") and their
columns mirrored; left-to-right tables are unchanged.

**W-156 A right-to-left line parted at a number keeps its spaces.** *(New in WP-L3; S2,
`insertSpaces`.)* In a right-to-left line, a gap of at least `SPACE_MIN_EM_FONT_CHANGE` em
between two runs is a word space when the page draws a space item in it. *Origin:* new.
*Why:* pdf.js parts a Hebrew line at each number and keeps the word spaces as items a fraction
of a point wide, so the runs met with almost no gap: "בשנת2021התרחבה" for "בשנת 2021 התרחבה".

*(Changed in WP-BW.)* Left-to-right lines too, with no smallest gap: a space item whose middle
lies in a gap wider than zero between two runs, and that is no wider than half the gap, is a
word space. *Why:* a tightly justified line
draws each space character a fraction of a point wide (or with a negative word spacing), so the
words met with a gap under `SPACE_MIN_EM`: "Enzyklopädisten,Historikerund Richter",
"Representatives,Committee" in reference lists and notes. The page's own space character is
drawn a fraction of a point wide; pdf.js also makes up a space item, exactly as wide as the gap,
for a gap of a tenth of an em or more where the font changes ("f (t" in maths), and a space
wider than half its gap is taken for that one and ignored. Two more conditions keep the rule
to word spaces: both runs sit on one baseline (within `SUPSUB_MIN_SHIFT_EM`), so a note
reference raised after its word stays against it ("generation⁶"), and the second run does not
start with a comma, full stop, colon, semicolon, question or exclamation mark or a closing
bracket, which a page sometimes draws after a space glyph ("Power , Vol."), and the first run
does not end with a hyphen or an opening bracket: some pages draw a space glyph after a
compound's hyphen to mark a place to break the line ("age-standardized"). *How it could go wrong:* a font that draws a space glyph inside a word (a broken
ligature) now opens a space there, as the PDF's own text layer does.

**W-2097 A space item after a Thai sign given twice.** *(New in WP-HT; S2 `insertSpaces`, W-156;
`word-gap.ts`.)*
Thai puts no space between words, only between phrases. Some files map every sign above or below a
letter twice (W-157), and between two pieces of a word the text layer then has a space item a
fraction of a point wide, which W-156 took for a word space ("ขั บเคลื่ อน" for "ขับเคลื่อน"). On a
page whose signs are given twice (`marksDoubled`), a space item between a run that ends on such a
sign and one that starts in Thai now counts only when the gap is more than `PHRASE_SPACE_MIN_EM`
wider than the line's own space between letters: the middle gap of its runs that hold no space
item, 0 with fewer than `LETTER_GAPS_MIN` of them. The space still stands in the line, marked
`insideWord`, and in the blocks as a white-space character of its own (`WORD_GAP`), and goes when S18
puts the book together: many stages tell a label, a caption or a table row from running text by its
words, and in Thai these spaces are the only words they can count. Taken out in S2, captions were
drawn into their photographs and table rows became pictures. After a letter, and on other pages, nothing
changes: a squeezed line there prints spaces as narrow as 0.06 em. *Why:* in a yearly report of 150
pages, gaps after a sign with a space item are within 0.05 em of the letter-spacing 9,000 times,
nearly all inside words, and more than 0.08 em over it in the 200 places where a space is printed.
*Could go wrong:* a letter-spaced line with a space item in every gap has nothing to measure by and
stays spaced out; a line squeezed hard on such a page loses a space after a sign.

**W-2098 A Thai phrase in a table's cell is no single word.** *(New in WP-HT; W-135, epub-narrow
`longestWord`.)* The fit pass gives a column at least its longest word. It broke Chinese and Japanese
text beside any character, but took a Thai, Lao, Khmer or Burmese phrase, which has no spaces either,
for one word: a table of two columns of offices and countries was too wide and came out as row
blocks. A phrase now breaks between letters, never before a sign on its letter, and a column still
has the `COLUMN_SOFT_CHARS` every column has. *Could go wrong:* a reader without the words of the
script parts one at the edge of a narrow cell, as it does in a paragraph.

**W-157 Indic vowel signs mapped twice or with nothing to sit on.** *(New in WP-L3; the
Devanagari profile's `normalise` and S2's item loop; S1 and S4 for the counts.)*
- Devanagari: a dependent vowel sign, anusvara or candrabindu given twice in a row (with or
  without a U+FFFD between) is given once ("कीी" → "की"); in such a run a consonant given twice
  under a reph is given once ("वर्षष" → "वर्ष"); a U+FFFD next to a Devanagari letter (and one
  space each side of it between two letters) goes. Across items: an item that starts with the
  sign the item before ended on loses it, and an item that is only U+FFFD, or that has no
  advance and only repeats the letter before, goes, the run before taking in its extent so no
  false word space opens. S1 does not count such a U+FFFD as garble (W-92).
- Bengali and Tamil: each profile says which vowel signs and viramas sit on nothing (no
  consonant, or nukta after one, before them; a two-part vowel's second part after its first
  is placed). W-121 gives up when more than `BROKEN_MATRA_PER_1K` per 1000 of the script's
  letters are such signs, as for Devanagari.
*Origin:* new. *Why:* a common Devanagari font export maps each vowel-sign glyph twice and the
"ि" piece to U+FFFD; W-121 gave the whole book up, though every letter was there. A sign twice
in a row is never Devanagari spelling. Bengali and Tamil books whose fonts map glyphs to the
wrong letters (legacy Bengali encodings, a Tamil font that maps "ற" to "ை") came out as
unreadable text; their orphan-sign rate is many times a correct book's.

*(Changed in WP-BK.)* Thai has the same font fault: some Thai fonts map each above or below mark
(U+0E31, sara am U+0E33, U+0E34 to U+0E3A, U+0E47 to U+0E4E) twice ("ปีี", "ที่่", "คำำ") and
the positioned pieces they draw with no character to U+FFFD, often as items of their own with no
advance. The Thai profile's `normalise` gives a doubled mark once (with or without a U+FFFD
between) and drops U+FFFD next to a Thai letter; across items, an item that starts with the mark
the item before ended on loses it, and an item that is only U+FFFD after a Thai letter goes. S1
does not count such a U+FFFD as garble (W-92), and a row of piece items after one letter all
count as pieces (for Devanagari too). *Why:* a Thai booklet gave up as garbled (3 % U+FFFD,
every one a piece), and converted Thai reports showed a box after every second tone mark and
doubled marks that readers stack. A Thai mark twice in a row is never Thai spelling. Two cases
are not the doubling fault. A U+FFFD between a consonant (and its tone mark) and sara aa is the
ring of a sara am drawn in two pieces ("จ�านวน" for "จำนวน"); it gives sara am, also when the
U+FFFD ends one item and sara aa starts the next. A tone mark twice before sara aa is the
doubling fault only on a page whose fonts double other marks too (a vowel sign or sara am given
twice in any item: "ว่่า" is "ว่า"); on any other page the second is the ring of a sara am
mapped as the tone ("น้้า" is "น้ำ", "ต่่า" is "ต่ำ"). *Why:* the first converted Thai papers
lost the ring and gave "จานวน" and "นา" for "จำนวน" and "นำ"; a report and a thesis abstract
whose fonts never double marks showed "น้้า" and "ซ้้า" for "น้ำ" and "ซ้ำ" (their fonts map the
ring as the tone mark: the single "้า" for "ำ" after a consonant there is left as it is, since
"น้า" and "ช้า" are words).

*(Changed in WP-EA.)* W-1480 handles unmapped pieces still present once the
line's text has been put in reading order.

**W-1480 An unmapped piece of a combining sign across items.** *(New in WP-EA,
S18 `repairMarkPieces`.)* In text of one style, a Devanagari vowel sign
or a Thai vowel, tone or cancellation mark
immediately followed by U+FFFD and then a space or punctuation keeps the mark
and the separator. Where the very same Hebrew point or cantillation mark appears
on both sides of U+FFFD and a space, with the repeated mark immediately
before a Hebrew letter, keep the mark once. *Why:* a font can put the unmapped part of a sign in the next text
item. Only after the items are joined, including putting Hebrew runs in reading
order, can we see the complete sign beside it. Otherwise a box follows a vowel
or a repeated mark splits a word. *How it could go wrong:* a genuinely undecodable
character after a complete mark could lose its warning box. Leave a replacement
between different Hebrew marks or between letters alone. The ledger records each
removed piece with its page, including any repeated mark (W-150).

*(Changed in WP-EA.)* A Thai or Devanagari vowel can precede a final consonant.
A replacement at that position may be a missing letter. Require an intact copy
of the same two words (the preceding word and the word ending in the sign)
elsewhere in the book, including the word boundaries. Only the original
unrepaired text can supply that evidence. Leave the placeholder visible when
only a prefix or a different context matches, or when an intact version with
one more letter also occurs. A style change alone does not bound a word.
An unseen longer form could still be mistaken for the attested shorter form.

**W-158 Vertical writing is read column by column.** *(New in WP-J; `src/script/vertical.ts`,
before S1, for the profiles marked `vertical`: Han and kana.)* A page is *vertical* when at
least `VERTICAL_PAGE_SHARE` of its characters, and at least `VERTICAL_PAGE_MIN_CHARS`, are CJK
letters in columns: runs pdf.js gives top to bottom (a vertical font), W-03's chains of upright
glyphs, and single upright CJK glyphs that no glyph beside them on their baseline carries on
(the short last column of a paragraph). Such a page is turned a quarter turn: the page's
top-to-bottom becomes left-to-right and its columns, rightmost first, become lines from the top.
So every later stage reads it as horizontal text, and a page in two tiers becomes a page in two
columns, the upper tier read first.
- Upright pieces inside a column (numbers set across it, Latin letters) turn with the column.
- Pieces set small (at most `RUBY_MAX_SIZE` of the column's size) right beside a column: kana
  and emphasis dots are **ruby** and are left out, with a W-158 "ruby" drop in the ledger
  (W-150); anything else (a note marker "(12)") goes on the column's line, raised by `RAISE` ×
  its size, right after the glyph it stands beside, so S11 makes it a superscript.
- Text drawn turned along a column (Latin set sideways) comes upright with the page. Upright
  text outside the columns (running heads, page numbers) keeps its place on the page, scaled to
  the turned page's size, so S5 still finds it at the edges.
- Pictures, paths and links turn with the page. The renderer maps a turned box back to the page,
  so a picture comes out upright; raw pixels, which S16 measures against turned boxes, are
  turned too. A destination's height on a turned page is dropped (its page start is the target).
- A page that is not vertical (horizontal text, a vertical title on a horizontal page) is never
  touched; W-92's vertical give-up still counts what is left on unturned pages.
*Origin:* new. *Why:* Japanese literature, journals and newsletters set in vertical columns
gave up as "vertical writing" (W-92), and a turned reading order is all they need: the text is
complete in the PDF. Ruby read as a line of its own would cut into every sentence it glosses.
The EPUB keeps horizontal writing; reading order is what matters on an e-ink screen.

**W-159 Bookmarks the PDF maker left are no contents.** *(New in WP-J; `junkFree` in
`s14-headings.ts`, after W-54's page and link-back entries are gone and before W-54 judges the
outline.)* An outline entry is left out, its children moving up a level, when its title is:
- a file's name: up to 60 characters with no path, ending in a document or picture extension
  ("Binder1.pdf", "Back pages.pdf", "190DC01A.JPG");
- a code: one token of 8+ Latin letters, digits, "_ - . ( )" with two letters or more and
  either an underscore and a digit, a hyphen and three digits, or letters between digits
  ("OLE_LINK2", "rainbow_Page_001_Image_0001", "CIR8329-001", "HBA0841R001"). A word with a
  note number glued on ("Recommendations261F") and a short hyphened name ("Covid-19") stay;
- a placeholder: "Bookmark(s)", "New Bookmark", "Structure Bookmarks", "Untitled", "Blank
  Page", "Slide", with or without a number, and the same words in Chinese and Japanese;
- the same title as an earlier entry's, on the same page (an outline given twice).
Sequence numbers glued straight onto every sibling's title ("1作品集目次", "2倉橋由美子…") are
cut off when there are `OUTLINE_MIN_ENTRIES` siblings or more and the numbers count up by one
from 0 or 1; a number set apart by a space or a stop ("1 Introduction", "1.") is a section
number and stays. What is left goes to W-54, where the entries left out count as generated ids
(an outline mostly of junk names no sections): with nothing left, or nothing W-54 calls
named, the levels come from style (W-56). "Chapter 3" and "Section 9" are titles, never
placeholders. The `bookmarks` check skips the same titles.
*Origin:* new. *Why:* binders, scanners, slide tools and the tag tree leave such entries in the
outline; each became a contents entry named after a file or a code, or a heading on whatever
block the entry landed on. A reader wants chapter names, and the book's own headings name its
chapters better than a file list does.
*(Changed in WP-R.)* A tag tree's element type standing alone as the title, spelt as the tag
("Document", "Article", "Sect", "Div", "Story", "Figure", "Formula", "Span", "Artifact", …), is
a placeholder too; types that are also section names ("Index", "Part", "Table", "Section") are
not taken. An outline with such an entry anywhere is the whole tag tree made into bookmarks (a
paragraph an entry) and goes whole: the headings come from style (W-56). Once "Structure
Bookmarks" was left out, its children "Document", "Article" and "Figure" and some 600 paragraph
entries became contents entries off their headings.

**W-160 Margin line numbers.** *(New in WP-K2; `marginLineNumbers` in `s5-furniture.ts`,
before the running-head candidates.)* A column of small integers in the page margin, one per
text line, is page furniture (kind `line-number`, in the drop ledger). Candidates are lines that
are a whole number of 1–5 digits set smaller than the text (at most (1 − `SAME_SIZE_TOL`) × B:
a list's, a contents page's or a form's numbers are at the text's size), outside the
page's text block (the 5th percentile of text lines' left edges, the 95th of their right
edges) by `LINE_NUMBER_GAP_EM` (0.5) em. They are grouped by their aligned edge (within 0.5
em; left edge on the left, right edge on the right). A column is taken when it has
`LINE_NUMBER_MIN_RUN` (5) numbers or more, they rise strictly by at most `LINE_NUMBER_MAX_STEP`
(5) from one to the next, and `LINE_NUMBER_ON_TEXT` (80 %) of them sit on a text line's
baseline (within 0.3 B), from one number to the next the value rises by the number of text
lines passed (for steps making up 80 % of the whole rise; *changed in WP-GL:* between numbers that
all rise by one a line of one word counts too, since notes with a web address alone on its line lost
their numbers; glosses beside verse numbered at every fifth line do not), and the numbers are not printed
again on the same rows elsewhere on the page. A table's number column (inside the text block),
a column of values that do not rise, a list's or reference list's hanging numbers (one per
item, not per line), a contents page's page numbers (they jump), numbers at the text's size and
a form's item numbers (printed again by the amount boxes) stay. *Origin:* new. *Why:* a technical report numbered every line in
its margin (179 … 222 down a page), and the numbers ran into the paragraphs.
*(Checked in WP-R.)* The text checks (`furnitureLines` in test/checks/checks.ts) leave margin
line numbers out of the PDF's words as well: five or more whole numbers down one side, clear of
the text block by 0.3 em, each 1 to 10 above the one before. text-missing had counted every
dropped number as a missing word.

**W-190 A book that is its pictures gives up.** *(New in WP-R; `textInPictures` in
`s17-quality.ts`, after the S17 gate.)* When the text outside figure regions holds under
`PICTURED_TEXT_MIN_SHARE` (30 %) of the book's words (two letters or more), and figure regions
hold the rest as their own lines, the converter gives up (`no-text`): the EPUB would be a title
over a picture of the page. *Origin:* new. *Why:* a one-page guide drawn as a ruled table of
prose was taken whole as a figure (W-114); while its title was a running head (W-19) the book
had no text and gave up, and once W-19 kept one-off titles the EPUB was the title and a picture.
Only a figure's prose lines (`FLOAT_PROSE_MIN_WORDS` words or more) count as pictured text: a
schedule or chart drawn as a picture holds short cells and labels, and its picture reads well.

*(Changed in WP-H.)* A table written as text (W-130, a figure block with a grid) counts as kept
text: its cells are text the reader can read and search, not a picture. *Why:* a two-page
errata list drawn as ruled tables had its first page taken as a picture and its second read as
a text table; W-190 counted only the headings as text and gave up a book that kept every page
(its other pages are attachments drawn as pictures in the PDF too).

**W-191 Artifact lines at the body's size are held, not dropped.** *(New in WP-R; S5, beside
W-05's sentences.)* An Artifact line at least (1 − `SAME_SIZE_TOL`) × B, with two letters or
digits, inside the page's middle (not the outer `ARTIFACT_EDGE_SHARE`), printed on fewer than
`RUNNING_HEAD_MIN_REPEAT` pages and under `WATERMARK_MIN_FRACTION` of them, is held as W-05's
Artifact sentences are: furniture through S16's float search (a picture that takes it keeps
it), and given back as text when no picture took it. *Origin:* new. *Why:* producers mark
section headings, a box's title ("Terminology", printed on two pages) and a two-box diagram's
figures as Artifact; W-05 dropped them, and the drop audit found the lost words.

**W-192 A watermark is drawn at one size.** *(New in WP-R; S5, W-22.)* A W-22 watermark's text
set at another size than the size most of its copies have (to the half point, within
`SAME_SIZE_TOL`) is not the mark there. *Origin:* new. *Why:* a journal's running head repeats
the title's second line in small type on every page, and W-22 took the 20 pt title line on
page 1 as a watermark.

**W-200 A one-off Artifact line at the page edge is held, not dropped.** *(New in WP-C; S5,
beside W-05 and W-191.)* An Artifact line in the outer `ARTIFACT_EDGE_SHARE` at the top or
bottom of its page, printed on no other page, with `ONE_OFF_MIN_WORDS` words of two letters or
more, is held as W-05's Artifact sentences are: furniture through S16's float search, given
back as text in place when no picture took it. *Origin:* new. *Why:* furniture is what repeats;
a line printed once carries information. Repository stamps above a paper's title ("Published in
final edited form as: <citation>") and first-page licence footers in 7 pt type were dropped by
W-05, and the drop audit flagged them as one-off furniture.

*(Changed in WP-M.)* W-310 holds such lines inside the page's middle too, in any size.

**W-201 A stack of small headings is a list.** *(New in WP-C; S14, W-56.)* A style key set
smaller than the body (ratio under 1 − `SAME_SIZE_TOL`) whose two or more candidates all stand
one after another in the block stream, with nothing between them, heads no text, so it is no
section level: its candidates stay plain text. *Origin:* new. *Why:* a paper's authors set one
name a line in bold small type beside the abstract came out as three h1 headings.

**W-210 A title cuts a picture's pieces apart.** *(New in WP-D; S16, `graphicClusters`, beside
W-114's prose bands.)* A line of two or more words in display type (`isDisplayType`: at least
`DISPLAY_TYPE_RATIO` × B) that lies inside a cluster of drawn pieces but touches none of them
cuts the cluster into bands, as a prose line does; it cuts at its top, so a piece level with it
(a logo beside a title) goes with the band below. *Origin:* new. *Why:* a journal's first page
drew a bar of badges ("Open Access", "RESEARCH") over the title and a logo beside it; the bar
and the logo made one "figure" whose picture held the title's first two lines, and the title
was read only in the picture.

**W-211 A run set out into the gutter stays in its column.** *(New in WP-D; S6, `cut`.)* A run
that reaches into a gutter's blank range but starts past the gutter's middle, an em or more
after anything before it on its line, is the right-hand column's, not a line across the page.
*Origin:* new. *Why:* a two-column reference list with hanging indents sets each entry's number
("32. Fujisawa Y, …") a little left of the column's other lines; the gutter, measured from those
lines, took in the numbers, so every entry's first line was read as a line across the page and
the two columns' entries wove together.

**W-212 A formula's loose scripts go back onto their line.** *(New in WP-D; S16, after the
display equations, `looseScripts`.)* A line in small type, alone on its row, with no word of
three letters and a maths sign or digit in it, joins the full-size text line it rides on (as
`attachScripts`, W-92 WP-E: under or over that line's extent, its baseline within the line's
size and more than 0.15 of it away) as a subscript or superscript. When a host run starts
inside the script's span (more than a point in), the script's runs go in together after the
host's run that its centre lies under, not sorted one by one among the host's runs; otherwise
all runs keep x order, which W-92's split of a line holding two displays relies on. *Origin:* new. *Why:* an inline "max" with its limit "[u,v]∈P" set under it, or a
sum's limits in a sentence, came out as a line of their own between paragraphs, and a limit
wider than its operator was split around it ("[u,v max]∈P").

**W-213 A hanging sign reaches as far as its limits.** *(New in WP-D; S3, W-11's
`clusterWithHanging`.)* A hanging sign (a text-style ∑ from a TeX extension font) is measured,
for the reach to the row it is drawn across, together with the small runs set right after it
(each starting within `LIMIT_CHAIN_EM` of the sign's or the last such run's end, its top in
the sign's lower half and no more than half an em under its foot: a subscript limit; a small
run by the sign's top is a script of what follows, not a limit). *Origin:* new. *Why:* "∑_{e∈E(G)} w(e)" at a line's start:
the limit is wider than the sign, so the row's next full-size run lay beyond the sign's reach
of 2 em, and the sign made a line of its own ("P" over "(G) w(e). The weight").

**W-230 An outline entry takes the heading it points at most closely.** *(New in WP-F3; S14,
W-54's `applyOutline`, `findMatch`, `cutHeading`, and W-159's `junkFree`.)*
- **Claims:** an entry's search (its target page, then up to `OUTLINE_PAGES_AHEAD` pages on)
  skips a candidate that another entry names (`OUTLINE_TITLE_MATCH`) and points at more
  closely: on a later page up to the candidate's, or on the same page lower than this entry's
  target and not below the candidate. *Why:* a paper's outline bookmarks its abstract's
  "Background / Methods / Results" at the abstract's page top; the look-ahead took the
  sections' headings a page on, and the sections' own entries anchored on body text or on
  the wrong heading ("Methods" on "Background").
- **Same title, other place:** W-159's repeated-entry test (same title, same page) now also
  needs the two at one outline depth, or their targets within `OUTLINE_SAME_PLACE` line
  pitches (or one without a y). *Why:* the abstract's "Background" sub-entry and the section
  "Background" share a page; dropping the second as a repeat lost the section from the
  contents. A section bookmarked twice a few lines apart at one depth (TeX's section and
  label bookmarks) is still one entry.
- **Headings in pieces:** the join counts rows, not blocks (a one-line piece overlapping the
  row before, such as a superscript "+/GFP" S3 left a line of its own, adds no row and may sit
  above the row's bottom), takes one more matching piece when it raises the match, and a verse
  block's last rows join the one-line candidate just below (within 2 LP) when together they
  match the entry. *Why:* a three-line heading came out with only its first line as the
  heading, or as verse, so the contents named the whole heading and the page had a piece.
- **Anchor fallback:** an entry anchored by its destination's x that finds no block of that
  column at or below its y tries every block at or below it before the page's first block.
  *Why:* an indented abstract sits right of the destination's x; its "Background" sub-entry
  landed on the page's masthead.
- **Check:** `nav-on-heading` takes a target whose text opens with the entry's label and a
  colon, a stop or a dash (a run-in head, "Methods: We studied …"; at most
  `HEADING_MAX_WORDS` words): the entry lands where its section starts. *Why:* abstracts set
  their heads run in; cutting each into a heading of its own would change the printed text.

**W-220 A label overprinted on a line is read by its middle.** *(New in WP-E2; S6, `joinRows`,
`overprintOrder`.)* Two pieces of one row that overlap across, one a note label (up to four
digits or note signs `* † ‡ §`, bare or in brackets) and the other a line that starts with a
letter and holds three or more words of three letters, the label starting within
`LABEL_REACH_EM` of the line's left edge, are ordered by their middles rather than their left edges; all other
pieces keep left-edge order (for pieces that do not overlap the two orders agree). The label
test keeps formulas out: a first version that took any one-word piece reordered maths letters
drawn over lines of a formula, and a word went missing. *Origin:* new.
*Why:* a printed web page whose note labels ("[3]") are drawn over the first word of the note
(its text box starts left of the label) read the label after the note's whole first line,
cutting the note's first and second lines apart ("…the country [3] seat of…"). Pieces of one
formula (both single tokens) and stacked lines of words (W-25) are untouched.

**W-250 No link inside a link.** *(New in WP-H; S18 writer, `renderContents` and
`renderInlines`.)* A printed contents entry that has its own target (W-77, W-102) is written as
one link; a PDF link on its text (W-103) and a note marker inside it are written without their
own `<a>` (the marker keeps its `ref-` id, so the note's way back still lands). An entry with no
target keeps its inner links. *Origin:* new. *Why:* XHTML forbids an `a` inside an `a`;
EPUBCheck fails the file (RSC-005, "Error while parsing file") and strict readers stop on it. A
report's contents page carried a PDF link on an entry the contents matcher also linked.

**W-251 A book read out of order gives up on fewer split sentences.** *(New in WP-H; S17,
beside W-84.)* When more than `ORDER_SCRAMBLED_FRACTION` (0.5) of the PDF's follow-on line pairs
(W-84's order test) are out of order in the book, the split-sentence share that gives up is half
of `MAX_BROKEN_JOIN_FRACTION`. *Origin:* new. *Why:* W-84 needs two signals, split sentences
and broken line order, and holds the split share to one value for every book. A book that reads
out of order more often than in order has lost its reading order on the second signal alone;
the split share then only has to confirm it. A scanned magazine with 61% of its follow-on pairs
broken came in just under the split limit after a small clip change (W-133) gave back two
words, and shipped as scrambled OCR text. Clean books measure 0 to 0.03 on the order share and
woven columns 0.05 to 0.52 (W-84), so the halved limit touches only books past every woven case
seen.

**W-123 Mathematical letters.** *(New in X4 round; S18, before assembly.)* Letters from the
Mathematical Alphanumeric Symbols block (U+1D400–1D7FF) in the book's text, nav labels and alt
text:
- maths italic (Latin, Greek, dotless ı ȷ, and the italic h U+210E) → the plain letter in `<i>`;
- maths bold (Latin, Greek, digamma) → `<b>`; bold digits → `<b>` digits;
- maths bold italic → `<b><i>`;
- script, bold script, fraktur, bold fraktur, double-struck (letters and digits), sans-serif in
  every weight and monospace are kept as they are: they carry meaning (𝒜 is not A), and the
  double-struck letters with a BMP form (ℝ ℤ ℕ ℚ ℂ ℙ ℍ) are BMP characters already.
The plain letter is the character's compatibility (NFKC) form. In inline text the letter takes
the style on top of the run's own (a subscript 𝑘 is `<sub><i>k</i></sub>`); in labels and alt
text it is the plain letter alone. Each kind mapped and kept is counted in the report
("W-123.italic", "W-123.kept-script"). Earlier stages still see the maths characters (W-03, W-92
count them). *Why:* many e-reader fonts lack the block and show boxes, and search for "k"
never finds "𝑘".

### S4 Book triage and sources (whole book)

**W-14 Resolve the outline.** Flatten the PDF outline and resolve each entry to a page index
(pdf.js `getDestination` / `getPageIndex`), plus a y position when the destination carries one.
The outline is **usable** when it has at least `OUTLINE_MIN_ENTRIES` entries and at least
`OUTLINE_MIN_RESOLVED` of them resolve; entries that do not resolve are recovered where
possible. *Why:* the outline is the author's own chapter list. Entries land on the heading, not
the top of the page (W-87).

**W-15 Adopt the struct tree (tagged mode).** *(WP-M: not built. Its coverage and sanity
limits `TAG_MIN_COVERAGE` 0.9, `TAG_LINE_PARA_MAX` 0.3 and `ORDER_VIOLATION_MAX` 0.1 were never
read by any code and were removed; this rule is a design note until tagged mode exists.)*
Tagged mode is on when the struct tree covers nearly all of the non-artifact characters *and*
passes both sanity checks:
- **Paragraphs:** few P elements are a single line followed by a P starting in lowercase. (Some
  tools tag every line as a P.)
- **Order:** within a page, the tree order seldom jumps upward inside a column (W-25 check).

In tagged mode, the roles are used as follows:
- tree order is the reading order;
- **P** boundaries are paragraph boundaries;
- **H/H1–H6** are headings;
- **L/LI/Lbl/LBody** are lists;
- **Table** marks a table region;
- **Figure** carries alt text;
- **Note** marks footnotes;
- Artifacts are furniture.

Cross-page joins, hyphenation, styles and EPUB assembly still apply. If the paragraph check
alone fails, keep the order and headings but rebuild paragraphs geometrically. We never trust
tags blindly. *Why:* good tags beat any heuristic, and bad tags are common enough to need a test.

**W-16 Book-level go / no-go before heavy work.** Apply the give-up rules W-91…W-93 to the S1
signals now, so we fail fast. *Origin:* new.

### S5 Page furniture (whole book)

**W-17 Candidate lines.** On each page, the candidates are:
- the top `FURNITURE_SCAN_LINES` lines, if they sit above the page's usual body top;
- the bottom `FURNITURE_SCAN_LINES` lines, if they sit below the usual body bottom;
- rotated text (W-04).

The usual body top is the most common first-body-line top across the book, taken separately for
odd and even pages; the bottom is found the same way. A candidate must also be separated from
the body by a gap of at least `FURNITURE_GAP_LP` × LP, or differ from the body in size or style.
Note: book statistics are not final yet, so the median line spacing of each page stands in for
LP here. *Why:* the position test protects body text.

*(Changed in WP-AN.)* The edge rows are counted in slots: the second row from the edge shares the edge row's slot when it overlaps it with a baseline under half an em away (W-805).

**W-18 Page numbers.** A candidate is a page number when its first or last token (punctuation
stripped) is a number N whose offset N − page index stays constant across at least
`PAGENUM_MIN_PAGES` pages or `PAGENUM_MIN_FRACTION` of pages. N can be Arabic, a Roman numeral,
or an exact match with pdf.js page labels (`getPageLabels`). The candidate line must have at most
`RUNNING_HEAD_MAX_WORDS` words. *Why:* front matter is often numbered in Roman numerals.
Requiring a constant offset means a
numbered paragraph is never mistaken for a page number.

*(Changed in WP-HI.)* An Arabic number may have five digits: a journal that counts its pages through
the year prints "35627".

*(Changed in WP-H round.)* A first token printed as a number with a full stop ("1.", up to three
digits) with words after it is a section number, never a folio; only the line's last token may
then be one. *Why:* a report that starts each numbered section on a new page ("1. Introduction"
on page 7, "2. How understanding has advanced …" on page 8, …) has a constant offset, so its
section headings were removed as page numbers and their contents entries landed on the text
below.

*(Changed in WP-FP.)* Exclude labels that start with a hash and
number followed by words when another label on the same row
has a different number. A sequence of such entries can share a
constant offset with the page index. A standalone page number
with a hash remains a candidate.

*(Changed in WP-R.)* A folio line on a page with nothing to repeat against (a one-page document, a page cut from a magazine): a row set apart at a page edge (W-17), smaller than the body by more than SAME_SIZE_TOL, of a bare number (arabic or roman) at one end and pieces of at most RUNNING_HEAD_MAX_WORDS words with letters ("Tech Notes, November 2013 … 15"). The number is a page number and the rest a running head. Before, the title stayed in and read as the first line of the next column's paragraph, which then came out in its small size. The number must be in its neighbour's size (within SAME_SIZE_TOL) and a column gutter (COLUMN_MIN_GUTTER_EM) away from it: a footnote marker before a URL ("⁷ https://…") is not a folio.

*(Changed in WP-K.)* A line in display type (at least `DISPLAY_TYPE_RATIO`, 1.5, × B) is never
a folio: a test booklet's cover title "Key stage 2" in 50 pt was taken as page 1's number and
removed. *Why:* folios are set at or under the body size; no new limit.

*(Changed in WP-BM.)* **A folio that sets the body's edge.** A page's outermost row, top or
bottom, that is a bare number alone (`bareFolio`: up to four digits, or a Roman numeral) is a
candidate even where W-17 does not set it apart (`edgeFolios`), when it stands a line clear of
the next row in (a baseline step of at least its own size; a number tucked against the last
line belongs to it). The constant offset above still decides. *Why:* a folio in the body's size and style, set close under the last line (under
`FURNITURE_GAP_LP` × LP) on most pages, becomes the usual body bottom itself, and then no page
offered it as a candidate: a maths paper kept its page numbers as paragraphs, and as headings
once its paragraph pitch moved half a point. A number heading inside the page is never an
outermost row, and chapter numbers at the tops of pages do not count with the pages, so both
stay. No new limit.

**W-19 Repeating running heads.** Normalise each candidate: lowercase it, turn digits into "#",
and strip punctuation and spaces. A candidate is a running head when its normalised text occurs
on at least `RUNNING_HEAD_MIN_REPEAT` pages within any window of `RUNNING_HEAD_WINDOW` consecutive
pages, *or* equals the book title, the author, or an outline title. Count odd and even pages
separately, since the left page often carries the book title and the right page the chapter.
*Why:* chapter-title running heads change every chapter. A window catches them where a
comparison against one page would not.
*(Changed in WP-F round.)* The heading an outline entry points at is not a running head: on the
entry's target page, the candidate row (lines on one baseline, read left to right) whose
normalised text is the entry's title, with or without its number, is left alone, unless the
page's body holds that title too (then the top row is the chapter's running head over its
heading). A report that opens every chapter with "1.0 Introduction" at a running head's place
kept no chapter headings before.
*(Changed in WP-E.)* A candidate of two or more numbers and no letter ("3.9.4 2.34.0
(2026-05-11)") keeps its digits in its key: folded, every changelog version heading at the top
of its page was the same key and repeated by its count of numbers. One number alone ("1.0"
before a head's title) still folds. A Sphinx manual's changelog lost its 80 version headings.

*(Changed in WP-FQ.)* On a landscape page a repeated sentence may be a story refrain.
Keep a top candidate ending in sentence punctuation if it is the only line of letters
apart from furniture, beside a picture at least a third of the page in each dimension,
with their tops aligned within one line size. Exclude it from the repeated-head and slot
tests. The ordinary page-number test still applies.

*(Changed in WP-K.)* A running head is one line. A top-edge line that runs on into the line
just below it (within `HEAD_WRAP_GAP`, 1.5, × its size, in its size and font, overlapping it
across) is the first line of a heading that wraps, and neither the repeat test nor the slot
extension takes it. *Why:* a slide deck's titles repeat their first line ("Slide 4. Weekly
positivity (%) of confirmed …") and sit in one slot; the drop ledger (W-150) showed every
slide losing its title's first line.

*(Changed in WP-K.)* A running head repeats. A line that matches the title, the author or an
outline entry but is printed on one page only is that page's heading, not its head. *Why:* a
journal paper's two section headings at the top of a page (each an outline entry) were
dropped as running heads; the ledger audit flagged them as furniture printed once.

*(Changed in WP-K, ledger audit pass.)* This holds for every line, not only title and outline
matches: the slot extension (a candidate in the slot of confirmed heads) takes only a line
whose text is printed at a page edge on two pages or more (heading rows counted, so a two-page
chapter's head over its heading still goes). *Why:* a code line at the top of a listing's page
sat in the heads' slot and was dropped; the audit flagged it as furniture printed once.

**W-2087 A head over the heading it names.** *(New in WP-HR; S5; changes W-19.)* A line at the top
edge is a running head, though it prints once, when a heading lower on the page says the same
words in type at least `HEADING_SIZE_RATIO` times as large. The heading may wrap, and one of the
two may leave out the section's number; two different numbers are two sections. *Why:* W-19 asks
for a repeat, so the head of a section that fills one page only stayed, and the title stood twice
in a row (a textbook with short sections, a report). The words are in the heading, so nothing is lost.
When the heading is the lettering of a picture (S16), the head is the only text that names the
section, and comes back (`giveBackHeads`).

**W-20 Removal is per line, never by a band.** Remove only the lines that W-18/W-19 classified,
plus Artifact content (W-05). Never apply a book-wide y cut-off or a fixed header height. *Why:* chapter-opening pages often start
higher or lower than others, and a band deletes their text.

**W-21 Repeated images.** An image whose box, within `REPEAT_IMAGE_POS_TOL`, and byte size, or
hash, recurs on at least `REPEAT_IMAGE_MIN_FRACTION` of pages is furniture (logos, page frames,
header ornaments). One exception: a small centred image that repeats *between paragraphs* is a
scene-break ornament (W-69). *Origin:* new. *Why:* otherwise every page repeats a logo.

*(Changed in WP-EU, W-1620.)* An illustrated parallel text page has a large
picture beside two passages divided by a line of ornaments. Where a majority
of pages have that structure, the repeated landscape layout is evidence of
a facing translation. Keep the book out of the slide refusal (W-93).
Identical picture dimensions and placement alone do not identify a repeated
logo in this layout (W-21). Keep the illustration with both passages.

**W-1833 Charts of one size at one place.** *(New in WP-GK; S5 `repeatedImages`.)* W-21 compares
images by place and pixel size, never by content, and one program exports every chart of a paper at
one size: four of its seven figures were furniture. An image at least FIGURE_MIN_EM × the type size
each way whose numbered figure caption starts just under or over it, with a number no other image
of the group has, is a figure, when that holds for more than half of the group. A logo or a
background has no number of its own, a banner has a figure's caption beside it on a page or two
only, and an image with the same caption each time stays furniture. *Could go wrong:* repeated charts with no numbered
caption are still taken for furniture; the ledger lists them.

Where the cover declares a language paired with English and the translation
credit supplies a language code, use the code for the first passage and
English for the second. Set direction separately on each paragraph.
Unlabelled editions retain the ordinary script heuristic. An illustrated
presentation with ornamental passage dividers could also meet this test.

*(Changed in WP-FD, W-1620.)* A narrower illustration beside a long
passage may finish before the divider. Require alignment to the top of
the opening line within half its font size, and at least one third of
the page's shorter side in each dimension. Keep the matching picture
before the first passage even if tall characters extend above it. Keep
style-derived headings inside the scene. Apply the declared languages
to headings and verse lines as well as paragraphs. Use the last
nonempty page for the translation credit. Confirm paired title breaks
against the repeated titles in the credits.
Where a passage has no explicit title role, discard a title-page style
that would otherwise leave the scene’s opening passage in front matter.

*(Changed in WP-FK.)* In a parallel passage, require detached Arabic
vowels or Gurmukhi sihari at word starts on at least two pages and
reject mixed ordering before moving them behind the base letters.
Keep links intact. Rejoin split RTL letters only with same-font
geometry, using the advance of an intact alef for shortened glyphs.
A zero-width ASCII overprint must lie inside touching RTL neighbours.

*(Changed in WP-FD, W-104.)* Trailing empty pages start after the final
text row of a multiline block so the last row keeps its original page
and its PDF links.

**W-22 Watermark lines.** A line with identical normalised text that appears anywhere on at
least `WATERMARK_MIN_FRACTION` of pages ("Licensed to …", "Downloaded from …") is removed, wherever
it sits on the page. *Origin:* new.
*(Changed in WP-E.)* A watermark is drawn once a page: text set at two or more places (x and
baseline, to 2 pt) on more than half of its pages is content repeated down the page, not a
watermark. A benefit-rates booklet's "single", "couple" and "lower rate" table rows were removed
from every page. The same mark drawn twice at one place (overprinted) is one place.
*(Changed in WP-G round 2.)* A piece of a row of body text is not a watermark: a line with
another line on the same row (baseline within 0.3 × size, sizes within `SAME_SIZE_TOL`) no more
than `GUTTER_MIN_EM` × size away is a word that S3 cut from a justified line at a wide gap. *Why:*
a report's key term ("superhydrophobic") ended such a cut piece on half its pages and was removed
from all of them.
*(Changed in WP-S2, W-402.)* A repeated line set in the page's text flow is not a watermark: one
clear of the page's outer tenth top and bottom (`LEDGER_EDGE_SHARE`) and drawn over no other
line, and that reads as text: at least `ARTIFACT_SENTENCE_MIN_WORDS` words ending in a full stop,
or `ARTIFACT_SENTENCE_LONG_WORDS` words (case is not asked). A line whose text the page prints
again in another line stays with W-22. Marks stay: a stamp at the head or foot, a word printed
across the text, and a form's short field labels repeated on each copy of the form.

**W-1760 A paragraph's line is no watermark.** *(New in WP-GC; S5, W-22.)* A paper names its own
subject in many paragraphs, and in a narrow column the same words can fill the same line on most
pages; W-22 then took a line out of each paragraph. Such a line stays when both are true: at most
half of the pages that carry the text set it at one height (from the top or from the foot, to
`MARK_HEIGHT_TOL`), and it stands in a paragraph: the line right above or below is text of its size
(`SAME_SIZE_TOL`), at a paragraph's distance (`HEAD_WRAP_GAP` × size), starting or ending where it
does (`COLUMN_NARROW_GUTTER_EM` × size), of `ARTIFACT_SENTENCE_MIN_WORDS` words or more, and no
other line is drawn over it. *Why:* a mark is laid at one place on the page, or at least apart from
the text. *Could go wrong:* a form's sentence repeated on each copy page at drifting heights now
stays in the text, which costs a repeat, not a loss.

**W-2095 Words of a repeated line in a script without spaces.** *(New in WP-HT; S5 `proseWords`,
W-402.)* The rule counts the words of a line to tell a sentence from a mark, and a line of Chinese,
Japanese, Thai, Lao, Khmer, Burmese or Tibetan is one word between spaces: no repeated line in those
scripts was ever kept. A run of one of them now counts a word for every `CJK_WORD_CHARS` (Chinese,
Japanese) or `UNSPACED_WORD_CHARS` (the others) characters. Latin counts are the same as before.
*Why:* a Thai journal's article form says on three pages how to write the authors' names, and all
three instructions were taken out as a watermark. *Could go wrong:* a long notice in those scripts
laid in the page's body, over no text, stays, as it does in English. *Not done:* W-1760 still counts
the words of a paragraph's other line by spaces. Counted by script it kept the last words of
advertising headlines beside a Japanese article, and the picture made of that column grew over four
headlines and into a sentence of the article.

**W-2096 The last line of a repeated paragraph.** *(New in WP-HT; S5 `endsRepeatedText`, W-22.)* A
paragraph printed again on most pages keeps its long lines (W-402), but its last line can be two
words, which W-22 took for a mark: the sentence lost its end. Such a line stays when the nearest
line above it is repeated on most pages too, stays under W-402, is of its size (`SAME_SIZE_TOL`),
at a paragraph's distance (`HEAD_WRAP_GAP` × size), starts where it does or further in, and runs
further to the right; nothing else stands on its row. *Could go wrong:* a mark of one or two words
laid right under a repeated paragraph, at its edge, stays.

**W-1773 A word and a number away from the folios.** *(New in WP-GC; S5, W-18.)* "Level 1" as the
last line of a cover's credits, on page 1, agreed with the count of the page numbers and was
dropped. A text with a word in it is no page number when the sequence has `FOLIO_PLACE_MIN` folios
or more and none on another page stands level with it (`FOLIO_PLACE_LINES` × its size, from the top
or the foot). *Could go wrong:* a worded folio at a place of its own on one page stays in the text.

**W-1883 An entry beside its number is no watermark.** *(New in WP-GP; S5, W-22.)* A list set in
columns can name one thing under several heads: the contents of a report whose chapters have
sections of the same name lost each such entry, on every page, and kept its number. A repeated
line stays when a piece that is a number and nothing else stands level with it (`SAME_ROW_EM` ×
its size), clear of it on the left or the right, and no other text of the row is nearer to that
number ("3. A sentence" has its own); that number is one of `NUMBER_COLUMN_MIN` or
more with the same left or right edge on the page, the next of them at most `NUMBER_STEP_MAX_EM` ×
its size above or below; and no line is drawn over it. A running head beside its page number stays
furniture even where the page's formula numbers share that number's edge. *Why:* a mark laid
over the page has no number of its own. *Could go wrong:* a mark that falls beside a column of
figures, clear of the text, stays, which costs a repeat, not a loss.

**W-1842 A title's first line is no watermark.** *(New in WP-GL; S5, W-22.)* A set of sheets titled
"What to do in / a flood", "What to do in / a storm" lost the first line of every title. A line
larger than the body (`SAME_SIZE_TOL`) that runs on into the next one (its size and font, within
`HEAD_WRAP_GAP` × size, overlapping it across) stays when that next line is not repeated as W-22
asks. *Why:* W-19 leaves such a line alone already; W-22 took it afterwards. *Could go wrong:* a
large stamp whose second line changes from page to page (a date) stays in the text.

**W-1843 A figure's label is no folio.** *(New in WP-GL; S5, W-18 and W-19.)* "Figure 2" at the top
of page 5 and "Figure 4" on page 7 count with the pages by chance, were dropped as page numbers and
gave the pages wrong numbers. A line of one word and a number is a label when it is printed on one
page only and its word stands, on at least as many pages as set it with a page number, with a
number that does not count with the pages (or counts with them below the page's place: "Table 1" on
page 3). A label is neither a page number nor a running head.
*Why:* a worded folio ("Page 5") counts on every page, and a chapter's running head ("Chapter 2") is
on several. *Could go wrong:* one-page chapters under a head "Chapter 2" keep that head.

**W-125 Stamp tokens.** *(New in X4 round; S5.)* A line that is one token of at least 8
letters and digits, with both, and no three letters in a row ("a1111111111"), repeated on the
same page at the same left (rounded to 1 pt) at least 3 times, is artifact furniture. *Why:*
journals hide such a column of codes under an update badge; it read as five paragraphs of
"a1111111111" on a paper's first page.

### S6 Reading order and columns (per page)

**W-1610 Columns interrupted by pictures.** *(New in WP-EP, S6.)*
In a run of at least three similarly wide adjacent columns, a picture
or inset quote can split one column into several strips. Reading the
strips across the page interleaves sentences. Restore whole columns
when the PDF draws the lines in sequence down each left edge, each
column contains running prose and a hyphenated word continues into
the next column. Require the regions to have actually mixed original
lines on one row. Leave two-column pages, row-major tables, ambiguous
drawing order and wider intervening headings alone. Reuse the original
lines and verify every run is accounted for exactly once.

**W-23 Rows and gutters.**
1. After furniture removal, group the page's line pieces into rows using the overlap test from
   W-11.
2. If the page has at least `COLUMN_MIN_ROWS` rows, look for vertical gutters. A gutter is an x
   range that:
   - is not covered by more than `COLUMN_CROSS_FACTOR` of the rows (so a full-width heading or
     figure caption does not hide it);
   - does not touch the left or right edge of the text;
   - is at least `COLUMN_MIN_GUTTER_EM` wide.
3. The column boundary sits at the middle of the gutter.

*(Changed in paper round.)* The gutter's blank range is narrowed to where no column line starts
or ends: a run that ends inside the found range moves its left edge right, one that starts
inside it moves its right edge left. A line whose words meet across the range with less than an
em between them spans it and is ignored. The boundary is the middle of the narrowed range, so a
ragged column edge does not push it into the next column.

*(Changed in WP-C.)* A gutter narrower than `COLUMN_MIN_GUTTER_EM`, down to
`COLUMN_NARROW_GUTTER_EM`, is the page's own (no grid needed) when two justified measures meet
at it: in at least `FLUSH_SHARE` of the rows with text on both sides, the text left of it ends
within `FLUSH_TOL_EM` of it and the text right of it starts within `FLUSH_TOL_EM` (or two ems
more, a paragraph indent or a hanging reference number) of it. Such gutters are added to those
the other tests find (normal width, grid, side columns) where they leave room for a column of
W-24's characters per row (at half an em each) beside each of those; a figure's labels do not
count as text there, and a column beside a figure meets its caption flush without making a
third column. A column
that runs short beside a figure spoils one gap's flush share while the other tests still find
it, and a side column meets the abstract ragged. Ragged table columns and word spaces that happen to line up do not end flush on the
left side. *Why:* three-column newsletters and two-column journals with 11–14 pt gutters in
9–9.5 pt type (1.1–1.45 em) read as one or two columns, their lines woven row by row; a
one-page document has no grid to fall back on.
*(Changed in WP-F2.)* The left side need not end flush when no row runs across the gap's
middle and, in at least `FLUSH_SHARE` of the rows with text on both sides, the text left of it
is a measure (W-24's characters per row at half an em each) that ends within `RAGGED_TOL_EM`
(2.5 em) of it; the right side must still start flush. A table's ragged label column ends
further off and stays one column with its neighbour. *Why:* a column whose fonts carry run widths up to 2 em off
(a magazine's three columns with 1.3 em gutters), never ends flush, and its lines were woven
with the next column's row by row.

*(Changed in WP-C.)* The blocks of rows that W-23's extension looks at again (a page with no
gutter over all its rows) are also cut where a run of at least `COLUMN_MIN_ROWS` rows with no
page-wide line (`GRID_PAGE_WIDE` of the text width) meets rows that hold one. A full-width
caption or abstract set less than `STRIP_GAP_LP` above two columns covered their gutter in too
many of the page's rows; it is now a band above them. A shorter run of narrow rows (a
paragraph's last line) stays with the wide rows round it.

*(Changed in WP-O.)* Only a run of running text: a run whose letters are no more than its
digits is a table's body, not columns under a caption. A table narrower than the text, its rows
read as lines of cells apart at tab gaps, made such a run under its caption and found a gutter
between two columns of figures, so the figures were read half a table at a time; tables whose
label-and-figures rows are page-wide cut the table into blocks of three rows the same way.

*(Changed in WP-C.)* A page with gutters is also looked at block by block: a block that keeps
all the page's gutters and finds more of its own (three columns of references above a
two-column abstract) is read with its own; the other blocks keep the page's. *Why:* the third
column's gutter was covered in too many of the page's rows by the abstract below it, so the
references were woven two lines at a time.

We prefer this to recursive whitespace cuts. *Why:* it is simpler, and its validation step
(W-24) rejects tables. A cut chosen purely by size lets the gap beside a figure beat the real
gutter. Running it after furniture removal keeps running heads from hiding the gutter.

*(Changed in WP-R.)* The flush test counts a side as flush only when its text there is a measure, at least COLUMN_MIN_CHARS_PER_ROW half-ems wide (W-24's column): a table of right-aligned numbers in the body's size meets its gaps flush too, and was read column by column. Rows whose text stops at a full-width (CJK) stop or comma just left of the gap are not counted: CJK text sits on a grid of whole cells, so each clause break leaves the same blank at the same x line after line (pinyin over characters read as two columns).

**W-24 Column validation.** Reject a column split, and keep the page single-column, if any
column has:
- less than `COLUMN_MIN_SHARE` of the page's characters;
- fewer than `COLUMN_MIN_ROWS` rows; or
- fewer than `COLUMN_MIN_CHARS_PER_ROW` characters per row.

*Why:* this protects tables, contents pages and page-number strips.

*(Changed in WP-H2.)* A narrow side column. When no gutter of the normal width (and no grid
gutter) stands, look again for gutters down to `COLUMN_NARROW_GUTTER_EM`. Such a gutter stands
when each side has at least `COLUMN_MIN_ROWS` lines and at most `OWN_PITCH_MAX_ALIGNED` of the
lines on the smaller side share a baseline (within 0.25 em) with a line on the other side. Two
text streams at their own pitch (a first page's affiliations, "Corresponding author" and
article history beside the abstract) then read one after the other; the share and
chars-per-row tests are not applied to them, since a side column is short by nature. Labels
and table cells sit on the text's baselines, so they still keep the page one column. *Why:*
these columns were woven into the abstract line by line, the largest word-order cause in the
dev set.

*(Changed in WP-C.)* Each narrow side gutter is judged on its own, and one also stands when the
two sides' own line pitches (the median step between successive lines under 1.6 × their size)
differ by more than `SIDE_PITCH_DIFF` of the larger: two streams at different pitches meet on
many baselines by chance. Glosses in 10.8 pt beside verse in 12 pt (13 and 15 pt pitch) share
half their baselines with it; a column of verse numbers on the verse's own baselines failed the
baseline test and, before, took the gloss gutter down with it. *Why:* a book with side glosses
on every page read verse and gloss line by line (the largest word-order file in the dev set).

*(Changed in WP-O.)* When one of the gaps fails, only a gutter that stands on the pitch test
stays: one that passes only on the share of shared baselines goes with the failed ones. A
table of rates (labels, some of them headings with no figures beside them, then two columns of
figures) has a label gap that shares half its baselines and a figures gap that shares all;
judged alone, the label gap read all the labels, then all the figures.

*(Changed in WP-O2.)* Only when the text right of a failed gap is figures (no more letters than
digits, as W-23's strip test). A news page's headline column beside a card whose short
captions share the card's rows has a failed caption gap of words; the headline gutter went
with it, and headline and card read line by line.

**W-117 Book-wide column grid.** *(New in paper round.)* Some papers set columns with gutters
narrower than `COLUMN_MIN_GUTTER_EM` (Typst and some class files use 0.8–1 em). Before ordering
pages, search each page with at least `COLUMN_MIN_ROWS` rows for W-23 gutters down to
`COLUMN_NARROW_GUTTER_EM`. A gutter found (within `COLUMN_GRID_TOL_EM`) on at least
`COLUMN_GRID_MIN_PAGES` pages and `COLUMN_GRID_MIN_FRACTION` of those pages (or, *changed in
check round*, on `COLUMN_GRID_ENOUGH_PAGES` pages, for a long paper with single-column
appendix pages) is a **grid gutter**. On each page:
1. W-23 gutters of the normal width win.
2. Else narrow gutters that sit on the grid are used.
3. Else the grid's gutters themselves (all of them, else each alone) are tried, and kept when
   W-24 accepts them and no line crosses them. *(Changed in check round.)* When W-24 cannot
   accept them (too few rows: a few lines between a page-wide caption and the foot), they are
   still kept when no line crosses them except page-wide lines above or below all the others,
   every column has text, and the columns hold at least 2 rows: a head "3.5. Removing User
   Tool" level with the other column's line is not one line with it.

A float region (W-114) that spans the page or crosses a gutter is a band boundary at its top,
like a spanning line, so the columns above it are read before the columns below it.
*(Changed in WP-C.)* Not when a body line sits beside it (overlapping its height, wholly left or
right of it): a picture two thirds of the page wide over the right column and the gutter, with
the left column running on at a shorter measure, parts no bands, and the left column is read
whole before the right one. Before, the left column's lines above the picture's top were read,
then the right column, then the rest of the left. *Origin:* new. *Why:* a narrow gutter on one page looks like
a wide word gap, but the same gap on every page in the same place is a gutter.

*(Changed in round A.)* A grid gutter is used on a page only when this page's column-wide lines
cross it on no more than COLUMN_CROSS_FACTOR of its rows, and the least-crossed gutter is tried
first. Column-wide is narrower than 0.8 × the text width, and with n ≥ 2 grid gutters on the
page also narrower than 1.5 × the text width / (n + 1), so a caption two columns wide in a
three-column paper is no column's line. Books with mirrored margins have two grids, one
for odd pages and one for even; on a title page that found no gutter of its own, the other
parity's gutter ran through the left column and the two columns interleaved.

*(Changed in round A.)* On a page with a single grid gutter the allowance is `GRID_SOLO_CROSS`
(0.3) of the rows, not COLUMN_CROSS_FACTOR: one gutter has no rival to prefer, and a two-column
page with a few spanning lines (a list, a reference) lost its columns. Rows that are table rows
(at least four words, 40 % of them holding digits) and lines inside a float do not count as
crossing it.

*(Changed in WP-H2.)* Each grid gutter also records its median distance from the page's text
left edge (the leftmost x at which at least `TEXT_LEFT_SHARE` of the lines, and at least 2,
start). When steps 1–3 find nothing, the grid's gutters are moved to that distance from this
page's text left edge and tried as narrow gutters (step 2). Mirrored margins shift the whole
text block on even pages, so the grid's absolute x missed every even page and they read as one
column, interleaving the two.

*(Changed in WP-AY, W-1000.)* The search counts the legend lines W-981 took into a figure, as it
did before W-981.

**W-1766 A page's own column edges in the book's gutter.** *(New in WP-GC; S6 `ownEdges`.)* The
book-wide grid (W-117) comes from pages whose right column may hold only indented text, so its
gutter is as wide as the indent. A last page with a few lines that start at the column's true edge
ran into it, and its two columns were read as one line per row. When the grid's gutters do not fit
a page, they are narrowed to that page's own text and tried again; both columns must then hold
running text (`COLUMN_MIN_CHARS_PER_ROW`; half its lines or more of `PROSE_WORDS` words, as a list
of file names beside their descriptions is not), stand side by side on two lines or more (a list and
the text beside the picture under it do not), and the gutter stays `COLUMN_NARROW_GUTTER_EM` wide.
A page where more than `OWN_EDGES_ACROSS` of the lines run across that gap is a page of full-width
text and is left alone. So is one where such a line shares a row with a column's own text: a table's
label beside its wide cell, not a title over the columns. And only a page as a whole is read so, never one block of it: a few
examples set in the text can part between two words at a gap the book has elsewhere (its index,
its references), and each sentence would be read as two halves.
*Could go wrong:* a table of two wide columns of words in a book of two columns, off its floats;
it was read by columns on every other page too.
A paragraph's last line with blank space under it (`STRIP_GAP_LP`) stays in its paragraph's block,
though short rows go on under the blank: the names under a foreword.

**W-1767 A card with a title tab.** *(New in WP-GC; S6 boxes, W-67's side boxes.)* A flyer sets
each notice in a frame with its title in a filled tab on the frame's top edge. The frame and its
tab are one box: the tab stands on the edge, starts at a corner, is narrower than the frame, at
most `TAB_MAX_HEIGHT_EM` tall, and holds one line. The card is read whole, title first, when
text of the page stands to its side, on its rows or not, and it goes where the text leaves `CARD_ROOM_LINES` lines of
room when no paragraph ends there. Boxes stacked edge to edge (an overlap of a tenth of an em) are
apart. *Why:* two cards beside a column were read across, a line of each in turn. A frame no taller than a tab
is another label (a name and a place stacked over a picture). A frame with nothing to its side
anywhere on the page (an article's abstract under its "Abstract" tab) is read where it stands. *Could go wrong:* a header band as
wide as its frame is a table's first row and is no tab.

**W-2183 A reference list in columns of its own under the text's columns.** *(New in WP-ID; S6
`referencesBelow`.)* At a paper's end the text can stop halfway down the page in both columns, with
the list set under it, again in two columns, in smaller type. The title stands over the first
column only, so the page read as two whole columns, and the text at the top of the second (who
wrote what, who paid) came out in the middle of the list, which ended there. The page is parted at
the title where in every column larger type stands above it, the list's lines start on one row and
the list's type goes on to the column's end. A list that runs on at the top of the next column, or
has text beside it, keeps the order it had.

**W-1768 A page's foot line is read last.** *(New in WP-GC; S6 `footLast`, S12, W-200.)* An
Artifact line printed once is given back as text (W-200). When it is the lowest line of a page of
several columns, stands in a column that is not the last, and nothing else is within
`FOOT_GAP_LINES` lines over it, it is a line of the page's foot (a publisher's name level with the
folio). It is read after the last column, and a paragraph may run on past it to the next page
(W-47). A box's inset is also measured without marks that hold no word ("1", "©" beside a block of
notes). *Why:* the publisher's name stood in the middle of a sentence. *Could go wrong:* a line the
producer did not mark as an Artifact is never moved.

**W-25 Order regions.**
1. A line that straddles a column boundary is *spanning*. Each spanning line starts a new
   **band**.
2. Read bands top to bottom. Inside a band, read columns left to right, or right to left on
   mostly-RTL pages.
3. Inside a column, read lines by baseline.
4. Tab-gap pieces of the same row that end up in the same column are re-joined into one line
   with a single space, or kept as separate cells if W-65 later finds a table.

We always re-sort rather than keep drawing order. *Why:* drawing order is often wrong in real PDFs (pages edited after layout,
InDesign threads).

*(Changed in round A.)* The short last line of a page-wide paragraph (an abstract's "disease 2019
pandemic.") stays in the band above the columns when it starts at the band's left edge, sits one
line pitch under the band's last line, and the next line is either missing, another band line
or further than 1.5 pitches below. Before, it was read as the first line of the left column.

*(Changed in WP-J.)* Two lines of words (more than one word each) put in one row whose boxes
overlap across more than half the narrower one's width are stacked, not side by side: they stay
separate lines in baseline order. A line holding a built-up fraction has a box tall enough to
reach the line above, and the two had been read as one row, the lower line first. Pieces of
one line of maths (a tall "´" over its "2") are not lines of words and are left alone.

*(Changed in WP-C.)* A line that spans some columns but not all, with another column's text
beside it (a baseline within `BESIDE_SPAN_EM` of its own), parts no bands: it is read in the
first column it covers. *Why:* captions and chart labels under a figure over two of three
columns each cut the left column, which runs on beside the figure, so its lines were woven
with the captions.

*(Changed in WP-M, W-171.)* "Mostly-RTL" is decided by the script profile (W-144): a page
reads its columns from the right when the dominant profile of its body text's letters
(`dominantProfile`) runs right to left. Lines with no letters (a chart's axis figures, a
table's years) no longer vote. Counted as lines, they outnumbered the Hebrew lines on a
report's chart pages, and the page's columns were read from the left. Side boxes (W-170) in
one row are placed from the same side.

**W-26 Keep a trusted order.** *(Removed in WP-M.)* It kept a struct-tree (W-15) or extractor
order unless it broke W-25 in more than `ORDER_VIOLATION_MAX` (0.1) of the transitions, but no
caller ever supplied a trusted order, so the branch, its `trusted` layout field and the limit
were dead and are gone. W-25 orders every page. *Origin:* new.

**W-27 Boxed asides.** A group of lines that meets all of these is a **sidebar**:
- it is narrower than its column by at least 2 em on both sides;
- it is set in a different size or font family;
- it is separated above and below by at least PP.

Output a sidebar as `<aside>` after the paragraph it interrupts, so it does not cut a sentence in
two. *Origin:* new. *Why:* this is mainly for
non-fiction. It is optional for version 1 (see Q-08).

*(Changed in WP-B.)* In the float pass (W-114), a graphic cluster with no image whose every
path is a thin piece (a frame's sides and corners, `FLOAT_TINT_THIN_EM` × B) and that holds
prose (at least 2 lines and 0.4 of its lines) is a framed aside: its text stays text and no
picture is made. A boxed note in a paper had become a figure with its prose inside. The
pieces must include both upright and level ones: level rules alone (a product grid's spec
lines, a form's answer lines) are not a frame, and taking them for one had turned a catalogue
page's grid into a page-sized figure.

**W-1776 Text the page's edge cuts is no sidebar.** *(New in WP-GC; S10 `cutByPage`, S12; changes
W-27, W-47 and W-640.)* A page's last group that does not end its sentence, and a page's first that
opens in lower case, is running text the page's edge cut, not a sidebar: nothing follows or comes
before it to be set apart from. Its lines but the last must be filled (`CUT_LINE_SHARE`), and a
caption that ends the page, or a block set in from another paragraph of the page (an example, a
definition), is left as it was. *Why:* with the notes under it taken out, a paper's last paragraph
on the page stood in the clear, and body text in a second cut of the text face became a sidebar cut
off from its other half. *Could go wrong:* a sidebar that runs over the page stays plain paragraphs.
In S12, W-47 follows it: a paragraph that fills a whole column is held past that column's end as
W-640 holds one, and it does not run on into a capital in type of another size (a chart's title over
the next page's text).

**W-170 Side boxes are read on their own.** *(New in WP-M; S6, `sideBoxes` in
`s6-boxes.ts`, `withSideBoxes` in `s6-reading-order.ts`.)* A filled or stroked rectangle
(a tint or a frame, from the page's painted paths) is a **side box** when:
- it is at least `BOX_MIN_WIDTH_EM` wide and `BOX_MIN_HEIGHT_EM` tall (× the page's median
  type size), and less than `BOX_PAGE_SHARE` of the page (else it is the page's backdrop);
- it overlaps no float region (W-114 owns a chart's panel or a table's frame);
- it holds at least `BOX_MIN_LINES` lines of two or more words, whose runs (the run's middle
  inside the box) lie wholly inside it, half an em of slack;
- where its edge cuts an S3 line, the two pieces are at least `BOX_EDGE_GAP_EM` of the line's
  size apart (a word gap there is a highlight behind a phrase, not a box);
- it is no table: more letters than digits, no row of three pieces, and no box with the same
  left and right edges within 1.5 em above or below it unless both are taller than 3 em
  (banded table rows);
- page text sits beside it (a line on its rows wholly left or right of it); or, with none
  beside it, the box holds columns of its own and the page without it reads as one column.

The outermost box wins (a frame round a tint, a panel inside a card). The page is ordered
(W-23…W-25) without the boxes' lines, and a line the box's edge cuts is parted there into its
pieces left and right of the box; each box is ordered on its own, with no grid (a two-column
reference box reads its left column, then its right). A box goes in after the region whose
lines sit beside it (the last such region in reading order; with none beside it, the last
region starting above it), at that region's first paragraph break after the box's top; else
at the first paragraph break of the regions read after it (the paragraph it interrupts runs on
into the next column); else before the paragraph it interrupts (the last break above it); only
with no break at all, after the region. Never in a sentence: a box put after a column's last
line had cut a sentence running on into the next column. A box with another box of the same
left and right edges touching it above or below, and none beside it on the same rows, is a bar
in a stack of bars (a "quick facts" list set as tinted bars) and is no side box; a grid of
cards has neighbours on its rows too. Boxes placed at one spot read in rows of boxes, each row from the page's
reading side (a grid of cards row by row). *Origin:* new; it carries out W-27's "after the
paragraph it interrupts" for boxes that are drawn. *Why:* a pull quote set over the gutter
or a callout set into a column shares the columns' rows, and S3 or W-25 joined its lines with
the column text on both sides, so sentences of the two columns and the quote interleaved row
by row (a privacy notice's grid of twelve cards read as a woven page; a magazine's tinted
panel cut the column beside it). The column text on either side now flows uninterrupted.

Boxes go into the page's columns, never the other way round. When the page without the boxes
has columns, each gutter of the whole page (ordered with its boxes) that no box lies across must
still be found without them, within `COLUMN_MIN_GUTTER_EM`; else the page is ordered whole, as
before W-170. On a flow chart of framed steps in four columns, taking out some of the frames
left the columns between them short of lines, the gutters moved, and two columns were woven.

*(Changed in WP-CC.)* A gutter of the whole page that is only the blank between a box and the
text beside it on the box's rows, where that column runs past it above or below the box, needs
no match without the boxes (W-1244).

**W-180 A TeX extension font's wide accents, and maths pieces in a sentence's row.** *(New in
WP-P; S3 `wideAccent` in `s3-lines.ts`, S16 `pageStrayMath` in `s16-floats.ts`.)* A TeX
extension font with no Unicode map gives its wide hats as "b" "c" "d" and its wide tildes as
"e" "f" "g", as it gives its sums as "P"–"Z" (W-11). Such a glyph, alone in its run, in a maths
font, and hanging from its baseline (more than `HANG_MIN_BELOW` of its box under it) is the
spacing accent it draws ("ˆ", "˜"), so W-11 keeps it on the row of the letter it sits over and
W-12 sets it on that letter ("μ̂"). And for W-92's count of maths-heavy pages, a stray maths
piece whose box meets a sentence's box in height, within `INLINE_PIECE_GAP_EM` of it across and
in the same column frame, is part of that sentence's inline maths, not stray. *Origin:* new.
*Why:* the hat over "μ" overlapped it, so S3 put it on a second line of the row; S9 broke the
paragraph there ("the proposed estimator μ" / "b has the form"), 91 of 731 paragraphs of a
statistics paper looked split, and W-84 gave the paper up; its scattered accent pieces also
made pages of prose count as maths-heavy.

**W-181 The maths give-up weighs the book's text.** *(New in WP-P; `strayShare` in
`detectFloats`, the check in `src/index.ts`.)* W-92's maths give-up (after W-114's pictures)
also needs the stray maths characters to be more than `MATH_CHAR_PAGE_FRACTION` of the body
characters of the book's text pages: the share that makes one page maths-heavy, now over the
whole book. *Origin:* new. *Why:* a page whose text is nearly all in equation pictures keeps a
few characters outside them, and two stray scripts there make that page maths-heavy; a paper
with a long appendix of displays (a fifth of its pages) gave up while 98% of its text read as
prose.

**W-2066 A listing's rows are not parted into columns.** *(New in WP-HO; S6 `orderPage`, before
W-23, `s6-listings.ts`.)* Rows one under the other, all in typewriter type, with blank space down
the page inside them, are read row by row when the page's other rows run through that space more
often than they stop on both sides of it, and when each piece after a gap starts on the character
grid of its row (a whole number of characters from the row's start). For the search for columns
such a row counts as one line that covers the blank space, and is no longer than that: a row made
longer could close the gutter to a note beside the listing. A second column that is no comment (a
comment starts with a comment sign) must have one left edge and fit beside the first in
`CODE_ALIGNED_MAX_CHARS` characters; else the listing is left to the search for columns, because
on a small screen its rows would wrap into the first column. *Origin:* new. *Why:* comments set out
to the right of the code, and short lists side by side, were read as two columns, first all the
left halves and then all the right ones; and an indented
block made a column of its own, so that a function's lines changed places. *Could go wrong:* two
short listings side by side under prose of the page's width, with no indents in the second, are
shown side by side as printed, and so read across. Wide columns are still read one after the other.

**W-2165 Small print beside a title is no part of the title.** *(New in WP-IC; S6 `besideTitles`,
`s6-beside-title.ts`, before the pieces of a row are joined.)* A caption or a source note set in the
margin beside a title shares a row with it, and W-25 joined the two into one line: the title, up to
the contents list, took in a line of the caption, and the caption lost it. The small print is a
block of its own when one of its lines, `BLOCK_MIN_WORDS` words or more, has a title on its row
that is set at `TITLE_RATIO` times its size or more and `TITLE_GAP_EM` of the title's ems away; when
two lines or more of one size and one left edge follow each other through it within `BLOCK_STEP`
of their size; when nothing but such titles stands beside it; and when no text of its size goes on
over or under it from another left edge (a paragraph wrapped around a quote). It gets a caption id, which
keeps it apart from the title and in one paragraph, and is read after the title's last line. *Why:*
a magazine sets the caption of a picture beside the title of the next section. *Could go wrong:* a
title whose second half is set in small type over two lines is read as a title and a paragraph.

### S7 Book statistics (whole book)

**W-28 Body size and font.** B is the font size carrying the most characters. The **body font**
is the font name carrying the most characters at size B, and its style (italic or not) is the
**body style**.
*Why:* counting characters rather than fragments is robust to fragmented extractions.

**W-28a Small type (WP-M).** Two sizes within `SAME_SIZE_TOL` (5 %) of each other are the same
type size; this one tolerance is used for body-size tests in S5, S9 and S16 (the title run's
`SAME_SIZE` and furniture's `SIZE_DIFF`, both 0.05, are merged into it). The **small-type cut**
is taken from the document's own size histogram: body type is B and every size in use within
`SAME_SIZE_TOL` below it, and the cut is halfway between the smallest of those and the next
smaller size the document uses. With no smaller size the cut is (1 − `SAME_SIZE_TOL`) × B. Note
lines (W-33), small paragraphs (W-39) and stray display scripts (S16, "Slivers") all ask "is
this smaller than body type?" and use this cut. *Why:* it replaces three fixed ratios (0.92,
0.9, 0.8) that drew the line in different places for the same question; a document's sizes
come in a few discrete steps, so the gap between B and the next step is where the line is.

**W-29 Line pitch and paragraph pitch.**
1. Collect the baseline-to-baseline steps between consecutive lines in the same region. Discard
   steps larger than 3 × the line height. Prefer steps between two body-size lines, unless they
   make up less than `BODY_GAP_MIN_FRACTION` of all steps.
2. **LP** is the top of the most common band: the modal step widened by neighbours within
   `SPACING_BAND_TOL` whose count is at least `SPACING_BAND_FRACTION` of the mode's.
3. **PP** is the peak of the most frequent band above LP that has at least
   max(3, `PARA_SPACE_MIN_FRACTION` × the line band count). Cap it at `PARA_FACTOR` × LP.
4. Apply the "mostly one-line paragraphs" swap: if the most common other band is
   *below* the main band and is frequent enough, that band is LP and the main band is PP.
5. Flag the book as **spaced** (blank space between paragraphs) when PP ≥ `SPACED_PARA_RATIO` ×
   LP *and* the PP band holds at least `SPACED_MIN_FRACTION` of steps.

Steps are measured on baselines, not tops. *Why:* fixed em steps break on double-spaced
manuscripts; a histogram of the book's own steps does not.

**W-30 Margins and first-line indent.** Compute these separately for odd and even pages. The
**left margin** is the most common line left, plus all lefts within `SAME_LEFT_TOL`. For the
**indent**:
1. Prefer *first-line pairs*: a line that reaches at least `FULL_LINE_FRACTION` of the column
   width, followed within 2 LP by a line starting further left. Record (this left, next left).
   The indent is the most common such left that lies more than `SAME_LEFT_TOL` right of the
   margin, when it has at least `INDENT_MIN_COUNT` occurrences and makes up at least
   `INDENT_MIN_FRACTION` of the lines starting there.
2. If no pair qualifies, use the second most common left cluster.
3. If the indent minus the margin exceeds `INDENT_MAX_EM`, the book is **not indented**.

Check this for odd and even pages separately; never apply one side's result to both. *Why:*
first-line pairs
avoid mistaking list or quote indents for the paragraph indent.

*(Changed in WP-AN.)* A region's hanging indent (endnotes, references) gives no evidence of a first-line indent, and step 2's cluster needs STEP2_MIN_SHARE of all line starts (W-800).

**W-31 Right edge and text width.** The right edge is the `RIGHT_EDGE_PERCENTILE` percentile of
line rights, not the maximum. Text width is the right edge minus the left margin. Compute these
per region as well (column width). A single outlier or a low footnote would skew a maximum.
*Why:* the "would it fit" test (W-34) needs a stable right edge.
*(Changed in WP-W2.)* In S9 a measure most lines reach (W-460) wins over the percentile.
*(Changed with W-2087.)* The margins are measured on the pages as printed, with the heads W-2087 takes
out: one line fewer moved the percentile from one column's edge towards another's, and cut paragraphs
on other pages.

**W-32 Local overrides.** A page with at least `LOCAL_STATS_MIN_LINES` lines whose own
modal left or text width differs from the book's by more than `LOCAL_STATS_DEVIATION` uses its own
margin, width and indent. Front matter, appendices and landscape pages often do.
*(Changed after KOReader review.)* The page's left is the smaller of its modal left and the
leftmost x that at least `LOCAL_BOOK_MARGIN_LINES` lines share: text never starts left of a
margin. A page set mostly as indented verse has its modal left at the verse indent while its
prose starts further left; taking the modal left there made every other verse line look
indented and split the stanza into one paragraph per line (alice p. 35). *Origin:* new.

*(Changed in X4 round.)* Caption lines are left out of the page's own statistics. *Why:* a page
of figures has more caption lines than prose; their left and width became the page's margin, and
the prose after equation (13) read as centred or right-aligned (a journal paper).

### S8 Footnote zones (per page)

**W-33 Find the note zone.** Scan up from the bottom of the body region (the last column of
the last band on multi-column pages). The **note zone** is the largest run of bottom lines
that meets all of these:
- the lines are small type: at most the document's small-type cut (W-28a; *changed in WP-M*,
  was `NOTE_MAX_SIZE_RATIO` 0.92 × B);
- the zone is separated from the body above by at least `NOTE_GAP_LP` × LP, or by a thin
  horizontal image or rule when the extractor reports one, or *(changed in integration)* by a
  baseline step of at least `NOTE_STEP_LP` × LP (a raised marker eats the white space, and
  pdf.js reports no vector rules);
- its first line starts with a **note marker**: a number, `*`, `†`, `‡`, `§`, `¶`, `‖`, or a
  letter, either superscript or followed by `.`, `)` or a space;
- *or* it is the top of the zone and continues a note from the previous page (W-74).

Remove the zone's lines from the body and keep them as raw notes in reading order.
*(Changed in paper round.)* On a multi-column page, the foot of **every** column of the last band
is scanned in column order, and also the page's last region when it is a full-width band below
the columns (notes set across the page). Each column's zone is found on its own, so notes at the foot of the left column are found
even when the right column ends in body text. *Origin:*
new. *Why:* in non-fiction, notes otherwise
interrupt sentences that run over the page break, and they wreck the cross-page join.

*(Changed in WP-HR.)* A small list under the heading "References" that counts from 1 is no note
zone, and neither is the foot of the next column when its first number follows the list's last.
It was cut from the text, and its lines came back as a paragraph each.

*(Changed in WP-BT, W-1210.)* Where these tests find no zone, a foot set close under the text in
the book's note size, opening with a marker the page raises as a reference, is still a zone.

### S9 Paragraphs (per page)

**W-34 Spare room ("would the next word have fitted?").** For a line L1 followed by a line L2 in
the same region:
- **spare room** = the region's right edge − L1's right edge;
- **next word** = L2's first word plus one space, measured from its run width in proportion to
  its characters.

L1 **had room** when the next word fits in the spare room with `FIT_SLACK_EM` to spare.
*Why:* it is the most reliable paragraph-end signal in
ragged and justified text alike.

*(Changed in language round.)* In an unspaced script (W-08) the next word is L2's first
character: a CJK line may break after any character.

*(Changed in round A.)* Text that wraps around a float or a picture (an encyclopedia infobox, a figure
set into a report) is measured against the narrower measure beside it, not the region's right
edge: a line overlapping an obstacle vertically and ending left of it takes as its right edge the
furthest right of the lines beside that obstacle, and so do lines just above or below that end
at the same edge. With no obstacle seen (a web print's CSS background picture), WRAP_RUN_MIN (4)
lines in a row ending at one right edge well short of the region's (more than 4 × edgeTol) are
such a measure too. S9 gets the page's float boxes and pictures at least two lines tall.

**W-35 Sentence end.** L1 **ends a sentence** when its last non-space character is one of
`. ! ? … : ;`, an em dash, or one of these followed by closing quotes or brackets. Leader dots
followed by a page number do not count (W-66). *Origin:* new. *Why:* a short line ending
in a comma is almost never a paragraph end.

*(Changed in language round.)* The sentence ends also include CJK and full-width `。．！？；：`,
Devanagari `।` and `॥`, Arabic `؟`, `؛` and `۔`, and a closing CJK quote `」` or `』`. The closing
brackets and quotes also include `）」』〉》】〕`.

*(Changed in WP-AE.)* The closing quotes also include `“` and `‘`, which close German and Czech
quotations (W-624).

**W-36 Paragraph break signals.** Walk the lines of each region. L2 starts a new paragraph when
any of these holds:
- (a) **gap**: the baseline step exceeds (1 + `LINE_STEP_TOL`) × LP, or, in a spaced book,
  exceeds the midpoint of LP and PP;
- (b) **indent**: the book or page is indented and L2's left is within `SAME_LEFT_TOL` of the
  indent position, unless L1 belongs to a list item whose hanging indent sits there;
- (c) **size change**: L2's reference size differs from the paragraph's by at least
  `SIZE_CHANGE_RATIO`, or L2 is entirely bold or mono while the paragraph is not, or the other
  way round. Small-caps runs (W-109) count at the size of the capitals they sit with, so a
  small-caps lead-in does not look like a size change;
- (d) **new item**: L2 starts a list item (W-62), or either line is a scene-break symbol (W-68)
  or a contents entry (W-66);
- (e) **sentence end with room**: L1 ends a sentence (W-35) and had room (W-34);
- (f) **justified short line**: the region is justified (W-37) and L1 stops short of the right
  edge by more than `JUSTIFY_EDGE_TOL`;
- (g) **dialogue**: L1 ends with a closing quote, L2 starts with an opening quote, and L1 had
  room;
- (h) **shape**: L2 starts neither at the region margin, nor at the paragraph's hanging indent,
  nor at the same left as L1 for a block that is centred or block-quoted (W-39).

*(Changed in X4 round.)* (c) also fires when the paragraph and L1 are in heading-size type (at
least `HEADING_SIZE_RATIO` × B), L2 is body size (within 5 % of B) and L1's size is more than
`HEADING_SIZE_RATIO` × L2's: a section title only a little larger than the body ("5.3 Context
Matrix…" at 11 pt over 9 pt text) is under `SIZE_CHANGE_RATIO`, and a title that runs close to
the right edge had no room, so it ran into its first paragraph.

*(Changed in paper round.)* Two guards:
- (b) does not fire inside a block set with a **hanging indent** (an unnumbered reference list):
  L1 did not end a sentence and ran full to the right edge; or L1 is in small type (below 0.95 ×
  B), did not end a sentence and had no room; or L1 sits at the margin, L2 at the indent, L2 ran
  full and the next line keeps L2's left. Body-size verse is not affected: its lines do not run
  full.
- (d) does not fire for a numbered (not bulleted) item when L1 did not end a sentence and had no
  room (W-34): "(Smith et al.," / "2023) do not…" continues the sentence. No item starts in
  mid-sentence.

We use no page-width gate (joining whenever the last line is wider than some fraction of the
page). *Why:* we combine the signals as "any signal breaks", and each
one is precise enough not to over-split, because (e) needs both sentence end and room.

*(Changed in round A, and in WP-M.)* Signal (a) uses the region's own line pitch: the median
step between body-size lines inside a sentence (L1 ends no sentence, L2 starts in lower case),
used when under 1.6 (`REGION_PITCH_MAX_RATIO`) times the book's pitch. WP-M dropped the floor of
3 steps and the 1.05 ratio under which the book's pitch was kept: a step inside a sentence is a
line step whatever its count, and a region pitch at or below the book's is still its own. Web prints set lines with superscript citations further apart, and every step of
the running text had read as a paragraph gap.

*(Changed in WP-J.)* Signal (a) and its region pitch:
- The region pitch is measured on the region's main size R (the size carrying the most
  characters) when R is larger than B, and scaled to body size (× B/R): an abstract set larger
  than the body had its steps judged against the book's smaller pitch.
- A region step at or over `REGION_PITCH_MAX_RATIO` × LP is still taken when it is the region's
  common step (at least half of its main-size steps within `LINE_STEP_TOL` of it), measured
  over the in-sentence steps where L1 had no room, and at least `WIDE_PITCH_MIN_SHARE` (0.8) of
  those no-room steps are at it: a double-spaced manuscript or thesis in a book whose pitch was
  set by single-spaced references. A spaced list of short entries has room on its lines and is
  not taken.
- A region at or over the book's paragraph pitch is not spaced: the midpoint test has no
  spacing to find.
- Inside a sentence (L1 ends none, L2 starts in lower case), when PP > (1 + `LINE_STEP_TOL`) ×
  LP, the step must pass the midpoint of LP and PP, or PP itself when L1 had no room: a line
  grown by inline maths or a tall glyph is not a paragraph gap.

(c) does not fire on a bold change when L1 ends no sentence, L2 starts in lower case, and L1's
last lettered run and L2's first have the same weight: a bold paragraph with one word in
another face, or a bold lead-in whose sentence runs on.

(f) does not fire when L1 ends no sentence and had no room for L2's first word, unless L2
starts a list item: a ragged caption or abstract inside a justified region wraps there.

*(Changed in WP-M.)* Inside a sentence, (a) measures the step less the room the lines' own ink
took: how far L2's ink reaches over its baseline past L1's, plus how far L1's reaches under its
baseline past L2's. *Why:* TeX opens the step around a line holding an integral with limits
("λ ∫₀ᵈ cosh(ϕ)dx"); now that W-11 keeps the integral on its line, the wider step split the
paragraph twice. The gap between the lines' ink is an ordinary line gap.

*(Changed in WP-M.)* (h) guard: a piece set under L1 closer than a line pitch (less
`LINE_STEP_TOL`), within L1's width and with no word in it, is part of L1's row, not a line of
text: its left is no new left, and the segment goes on. *Why:* a fraction's denominator that S3
left on a line of its own ("21" of "the probability is 6/21") broke the paragraph after it. It
only stayed in by luck, when a wrong paragraph break just above it made it the segment's second
line, and the fixed step above then exposed it (Poincaré).

*(Changed in WP-AN.)* (c): no weight change where the sentence wraps, nor once the paragraph has a line in L2's weight (W-806). New soft breaks: the next bare note number (W-801) and an entry that ends on its turnover line (W-803).

**W-2110 A year does not change a bold sentence's weight.** *(New in WP-HI; S9 `sameWeightAtJoin`;
W-36 (c).)* A bold line that had no room and ends in a word, but no sentence, runs on into a line
that opens with a number of four digits or more in the same weight ("**… accounts opened after**" /
"**1983.** You must …"), though the rest of that line is regular. No list counts that far, so it is no item's
number. *Origin:* new. *Why:* the bold lead of a numbered item was cut there and became a heading.
*How it could go wrong:* a bold heading that fills its line over a paragraph that opens with a bold
year.

**W-2035 Two pieces of one row are no line step.** *(New in WP-HI; W-36 (a).)* A step under
`SAME_ROW_EM` of the region's main size is left out of the steps the region's pitch is measured
from. *Origin:* new. *Why:* on a page of formulas, the pieces of cut formulas and lone subscripts
outnumbered the text's steps; the pitch came out near zero, and every line of the page's
paragraphs stood alone.

**W-37 Justified-region test.** A region is **justified** when at least half of its lines reach
both edges within `JUSTIFY_EDGE_TOL`. We do not require equal word gaps. *Why:* a test of word
gaps equal within 1 pt fails on rounded per-glyph spacing, which pdf.js output often has.

**W-38 Deliberate short lines become line breaks.** A run of `VERSE_MIN_LINES` or more
consecutive lines that all had room (W-34), with no sentence-end requirement, starting at the
same left, is a **verse or address block**. *(Changed after KOReader review.)* Output it as a
`<div class="verse">` holding one `<p>` per printed line, so a long line wraps with a hanging
indent. Record each line's indent from the block's left in steps of `VERSE_INDENT_STEP_EM` × B
(at most `VERSE_MAX_INDENT`) and give an indented line class `i1`…`i3`; alternating and indented
lines then keep their shape. Centred verse keeps its lines centred. A single such line that does not end a sentence and is followed by a line starting at the
margin is a paragraph end, unless that line starts in lowercase *(changed in integration: a
lowercase start is a continuation; a superscript note marker can leave a prose line short)*. *Origin:* new. *Why:* poetry,
letters, addresses and epigraphs keep their line breaks.
*(Changed in paper round.)* A segment of 4 or more lines where at least max(3, 0.6 × n) lines end
flush at the segment's own right edge is justified prose set to a narrower measure (an inset
abstract), never verse.
*(Changed in WP-F3.)* A segment of at most `HEADING_MAX_LINES` lines all set at
`DISPLAY_TYPE_RATIO` × B or more is a title broken over lines ("Holistic Perspectives on /
Reform Spaces and Pathways"), never verse and never split by the single-line rule above: verse
is set in the body size, and a title broken
for balance has room on every line. *Why:* such a title came out as a verse block, so the
outline entry naming it found no heading (nav-on-heading in both the dev and new-publisher sets).

*(Changed in WP-AP.)* W-845: a bold numbered section head of up to HEADING_MAX_LINES lines is no verse.

*(Changed in WP-AW.)* A run-on had room only for L2's first two words (W-961); in a segment with a
lower-case run-on, a capital after a line that stops in a word or a comma is a run-on too (W-962);
a segment that wraps at its left and breaks with room only at sentence ends is prose (W-963); none
of these for a segment with a line in an unspaced script (W-964), and W-961 keeps one word of room
before an item label (W-965) or a gloss set in its line's columns (W-966).

*(Changed in WP-BI.)* The single-line rule also holds inside a block set in from the region's
margin (`insetLineEnds`), where L2 never starts at the margin: L1 had room, ends no sentence and has
no list marker, L2 opens with a digit or a capital at L1's left in L1's size, both lines sit right
of the margin, W-783 (`wrapsAtMeasure`) does not hold, and L1 had room for L2's first word (or its
leading number and the word after it, W-804) against the widest line at that left in the segment.
A part cut off this way is a block quote like the block, not centred or set right. *Why:* a quoted
law's article title ran into its first clause ("Art. 32 Strafverfahren 1 Jede Person …"), and so did
other set-in lists of one item a line.

*(Changed in WP-DW, W-1452.)* Lines with formulas in running text are never verse.

**W-39 Paragraph attributes.**
- **Centred:** both side gaps match within `CENTER_TOL`, the left is not at a common margin or
  indent, and for multi-line paragraphs the first line is centred too.
  *(Changed in X4 round.)* In a full-width region, a paragraph of one or two lines that is
  centred on the odd or the even pages' text block (S7) is centred too, though not on its own
  page's margins: a page whose margins came out shifted (a story's first page set further in)
  still centres its title on the book's measure.
- **Right-aligned:** the left gap is more than `RIGHT_ALIGN_RATIO` × the right gap.
  *(Changed in WP-E.)* Not when the lines after the first (two or more of them), or all of its
  two or more lines, start at one left, within the frame's edge tolerance: the block is inset (a journal abstract set in from the
  page's margin in a full-width region, whose frame is the page's margins), and its left edge is
  straight, not ragged.
- **Block quote:** every line starts at least `BLOCKQUOTE_MIN_EM` right of the margin and the
  right edge is inset or ragged → `<blockquote>`. This is new: a block quote is neither a
  margin nor a line break per line.
- **Small:** reference size at most the document's small-type cut (W-28a) → class `small`
  (epigraphs, letters). *(Changed in WP-M: was `SMALL_TEXT_RATIO` 0.9 × B, a second cut beside
  W-33's 0.92 for the same question.)*
- **Gap before:** see W-70.

Do not emit text-indent, justification or font-size; the reader's settings control those.
*Why:* e-readers should own the body typography.

*(Changed in WP-DW, W-1453; W-1450.)* A lone line set in that ends on an operator is no quotation, nor is an abstract.

**W-40 Lines that join.** When no break signal fires, append L2 to the paragraph with one space.
At a line-end hyphen, W-50 decides. At an em dash, W-53 decides. Never insert a space after a
line-final `/` when L2 starts without a space and the joined text looks like a URL.

*(Changed in language round.)* The join puts no space when the last character of L1 and the
first of L2 are both unspaced-script letters (W-08), or when either is CJK punctuation. The same
holds for the joins of S11 (inline runs) and S12 (across pages and columns).

*(Changed in WP-DW, W-1445.)* The URL test also joins after a dot before a path and after a bare scheme, and the reference list uses it.

**W-41 Monospace code blocks.** A run of two or more consecutive mono-font lines (W-59), in a book
whose body is not mono, becomes `<pre>`. Each line keeps its leading spaces, calculated as
(left − block left) ÷ the mono character width, and its line break. Mono lines are never joined
as prose. *Why:* for
technical non-fiction.
*(Changed in WP-FR.)* For preformatted blocks, prefer `white-space: break-spaces` where
supported so preserved spaces wrap inside the viewport at large sizes. Keep `pre-wrap`
as a fallback and leave the code text and indentation intact.

*(Changed in language round.)* A run that contains unspaced-script characters is never mono:
CJK fonts are fixed-pitch, so every line of a Chinese book read as code.

*(Changed in WP-AP.)* W-848: a line in display type is no mono line.

*(Changed in WP-BC.)* W-1080: a paragraph of one mono line is a code block too.

*(Changed in WP-FH.)* Within a code block keep literal spaces. For a
left-to-right gap spanning 2 to 16 character cells within 0.2 cell, restore
that many spaces if the words still match the line. Use at least two
similar baseline steps of 1 to 2 em to estimate line pitch. A gap of twice
that pitch restores a blank line. Allow 1.5 points of rounding error.

**W-2085 Speech set with dashes is no list.** *(New in WP-HR; S9 `speechDashes`, `markSpeech`;
changes W-62.)* French, Spanish, Italian, Portuguese, Polish, Russian and other books open each
speech with a dash at the paragraph's indent. The dash was a bullet to W-62, and as the second
line goes back to the margin and does not hang under the first word, W-63 cut the item there:
the speech stood as an item of one line and a paragraph with the rest.
- The book is read first. It sets speech with dashes when `SPEECH_MIN_LINES` lines or more open
  with a dash (any dash, with or without a space) and a capital, and these are
  `SPEECH_OPEN_SHARE` of all lines that open with a dash; when at most
  `SPEECH_HANGING_MAX_SHARE` of those that wrap hang their second line under the first word;
  when `SPEECH_CLOSED_SHARE` of their paragraphs close as sentences do; and when
  `SPEECH_MARKS_SHARE` of them ask or exclaim.
- In such a book a line that opens so is no item, unless its second line hangs. Nor is a dash
  before a lower-case word when the line above ended a sentence, or when the line stands at the
  margin of an indented book and the line above does not end in a colon or semicolon.
- It starts a paragraph at the first-line indent, and at the margin where the book indents no
  paragraph, when the line above ended a sentence. In an indented book a dash at the margin is a
  second speaker inside the paragraph, whose line goes on. A quotation set further in than the
  indent has none of its own: a dash there opens a paragraph as in a book with no indent.

*Origin:* new; the fault was as old as W-62. *Why:* four settings of two novels had 8,207 speeches
as items, 4,781 of them cut after the first line. A single speech cannot be told from an entry by
its look, and a book can: no list hangs nothing, closes every entry as a sentence and asks
questions all through.

**W-2086 An item set as a paragraph is whole.** *(New in WP-HR; S9 `segmentEnd`; changes W-63.)* A
bullet at the first-line indent, whose sentence is not over and whose next line goes back to the
margin with no room left above for its first word, takes the lines at the margin. Not when that
line opens with a capital: it may be the paragraph under a short item with no full stop. *Why:* French
and Word documents set lists with a first-line indent and no hanging one; each entry was cut
after its first line.

**W-2089 Initials are no list marker.** *(New in WP-HR; S9 `lineInfos`; changes W-62.)* A line that
opens with a person's initials, two or more with a space or hyphen between them, and then a name
("L. T. Baranskaya, …") is no item with the marker "L." when the line above ends no sentence. *Why:*
the authors under an abstract's title stood as a list of one entry, and a reference was cut where a
line of its authors, or its publisher ("London: / I. B. Tauris"), began with initials. After a full
stop the name may open an entry of a list of works: its lines hang, and it stays an item like the
entries around it, which open with one initial. One initial ("J. Petta") cannot be told from an item.

### S10 Block types (per page)

**W-2067 A table or a picture parts the listing it stands in.** *(New in WP-HO; S9, with W-41.)*
A run of code lines ends where a float or a picture of the page stands between two of them, so that S16 puts the float there; a part of one line is still code. *Origin:* new. *Why:* a program's printed table between its commands
was read after the last command, away from the command that printed it. *Could go wrong:* each part
is set from its own left edge, so a part whose lines are all set in loses that indent.

**W-2068 A listing's columns stay in line across a wide gap.** *(New in WP-HO; S10 `codeText`,
with W-41.)* A gap of more than `CODE_GAP_MAX_CELLS` characters in a code line becomes one space.
Where another row of the block starts a piece at the same place, that is a column: the rows keep their places, and the blank space that runs down the whole block there is
narrowed to `CODE_COLUMN_GAP` characters. A block keeps the single spaces when a row would still
be longer than `CODE_ALIGNED_MAX_CHARS`. *Origin:* new. *Why:* two sorted lists side by side read "a120 a2", with nothing to
show which list a name is in. *Could go wrong:* the columns of a wide listing still close up,
because in line they would wrap in the middle on a small screen.

**W-2145 Code set on a grid keeps only the spaces that leave a column empty.** *(New in WP-HZ;
extractor, `src/extract/cells.ts`.)* A listing may give each character a column wider than its glyph
and set each word in the middle of its columns. The gaps beside a word of one character (a dot, a
quotation mark, a bracket) are then wide enough to read as a space. For fonts of one width whose
letters stand at least `SPREAD_MIN_EM` apart (the middle one of `SPREAD_MIN_PAIRS` or more pairs
of one size on the page, in lines all in such fonts) and at one distance (`GRID_SHARE` of them
within `GRID_TOL` of a column), the column is that step from letter to letter; a gap is a space only when the next
character starts `EMPTY_COLUMN` columns or more after the one before it. A space that the page
draws always stays, and a piece of a line that also holds letters of another kind of font is left
alone. So is a gap between two Chinese or Japanese letters: a later stage reads letters set apart as
a whole, and closing some of their gaps would hide the others from it.
An item that ends at a gap closed here is widened to the next one, so that S3 reads no space either.
*Origin:* new. *Why:* "openai . py", "execute ()", "https :// api . openai . com" can't be copied
and run, nor read as printed. *Could go wrong:* a typesetter that squeezes a line to half a column
between two words loses that space; print shows none there either.

**W-2146 On a grid, indents and gaps are counted in its columns.** *(New in WP-HZ; S10 `codeText`,
`gridColumn`, `onGrid`; changes W-41 and W-2068.)* W-41 counts in the characters' own width, which
on a grid is less than a column: an indent came out too deep, and a gap inside a line fitted no
whole number and became one space. The column is the middle value of what the gaps of one space in
the block give, each word standing in the middle of its columns (`CODE_GRID_MIN_GAPS` gaps or more,
and `CODE_GRID_MIN_SHARE` wider than a character); every indent and gap is then the nearest number
of columns. A block without such a grid is counted as before. *Origin:* new. *Why:* behind line
numbers an indent is a gap inside the line, and in some languages it is the program's meaning.
*Could go wrong:* a listing of a few lines shows too few gaps to find its column.

**W-2065 Lines all in typewriter type are no equation.** *(New in WP-HO; S16 `detectPageFloats`,
with W-92.)* In a book whose body type is no typewriter face, a display whose every line is in
typewriter type is a program's lines and stays text, whatever signs it holds. A line in another
face, a sign from a maths font or an equation number in the text's face keeps it a display, and a
typescript's typed displays are drawn as before. *Origin:* new. *Why:* "k > 0) || p == 0) &&" reads
as maths: parts of listings became pictures, and where a listing stood in a frame the picture took
some of its lines and left the others. *Could go wrong:* a formula set wholly in typewriter type
is text, its signs in one line.

**W-42 Heading candidates.** A paragraph is a heading candidate when it has at most
`HEADING_MAX_LINES` lines and `HEADING_MAX_WORDS` words, does not end with `.`, `,` or `;` (but may
end with `?`, `!` or `:`), and has at least one cue. *(Changed in integration:)* a bare number
or Roman numeral, a chapter label ("CHAPTER III."), and a title directly below such a label
(W-44) may end with `.`; S10 and S14 both accept it, and the nav label drops it.
- (a) its size is ≥ `HEADING_SIZE_RATIO` × B;
- (b) it is entirely bold, small caps or all caps, and the body is not. A small-caps lead-in that
  covers only the first line of a longer paragraph (W-109) is not this cue;
- (c) it is centred *and* isolated, with a gap of at least PP above (or at the page top) and
  below;
- (d) it matches a chapter pattern (W-43);
- (e) it is the first text on a page that follows a short page (W-45).

*(Changed in language round.)* "Words" counts each unspaced-script character as half a word
(rounded up), and "all caps" (cue b, W-56, W-109) needs at least one cased letter with no lower
case: Han, kana, Devanagari and Arabic have no case, so every line of such a book was "all
caps".

**Mid-sentence veto:** if the previous page ended mid-sentence (W-46) and the only cues are (c)
or (e), it is not a candidate. *(Changed in X4 round.)* The veto applies only to the page's
first text block, the one that would carry the sentence on: a centred, isolated line lower on
the page is judged on its own cues ("十" was a paragraph and "九" a heading in the same book). Underline is not a cue (no vectors are read for it). *Why:* several
weak cues together are needed in fiction, where chapter titles are often body-sized and
centred.

*(New in WP-G; S14, before W-55.)* **Face cue, learnt per document.** Many journals set their
headings at about body size in a face of their own whose name does not say bold ("AdvP41461E"
over an "AdvP49811" body, a Univers cut over Times, an italic used for nothing else), so cue (b)
misses them. A face other than the body face (W-28) is a *heading face* when at least two
paragraphs are set wholly in it and are heading-shaped, and they are more than half of all the
paragraphs set wholly in it. Heading-shaped: within the line and word limits above, holding a
letter, not ending in `.`, `!`, `?`, `:`, `;` or `,`, and followed by a paragraph with text in
another face (the text the heading introduces). Inline use of the face (emphasis, names) is not
counted. Those paragraphs become candidates; their W-55 style key carries the face, and when
two keys differ only in face, W-56 ranks the rarer one higher (a paper's sections are fewer
than its subsections). No new limit: "two" and "more than half" are a repeat and a majority.
*Why:* 40 papers (mostly from one open-access archive) found under half their JATS section headings; in the 44 we looked
at, the commonest cause was this (sections and subsections in their own faces), ahead of run-in
headings and numbered headings set as lists.

*(Changed in WP-AP.)* W-841: a display title under a bare chapter word may run past HEADING_MAX_LINES; W-846: a bold numbered section head is not held to HEADING_MAX_WORDS; W-842: a lead-in with only figures after it gives no all-caps cue.

*(Changed in WP-DW, W-1454.)* On weak cues alone, a line with a maths sign or a run-on last word is no candidate.

*(Changed in WP-DW, W-1448.)* The face cue reads a paragraph after a statement's wide gap as after a break.

**W-43 Chapter patterns.** The whole paragraph, with case ignored, matches one of:
- a chapter word followed by a number, Roman numeral or number word (one … ninety-nine), with
  an optional title after `:`, `.` or `—`. The chapter words are Chapter, Part, Book, Volume,
  Section, Act, Canto, plus localised forms (Kapitel, Chapitre, Capítulo, Capitolo, Hoofdstuk,
  Глава, Teil, Partie, Parte);
- a bare front or back word: Prologue, Epilogue, Preface, Foreword, Introduction, Afterword,
  Acknowledg(e)ments, Dedication, Interlude, Appendix, Glossary, Bibliography, Notes, Index,
  Contents, About the Author;
- a bare number, Roman numeral or number word on its own line *with* cue (a), (b) or (c).

**Guard:** a pattern that is followed by prose ("Part of the problem was…") fails, because the
token after the chapter word must be a numbering token or the paragraph must end there.
*Why:* "Part of…" read as a part heading, and a lone "vi" read as a heading, are avoided by
requiring the whole paragraph and a numbering token.

*(Changed in language round.)* Chapter labels in other scripts, with an optional title after
them:
- Chinese and Japanese: 第 + a number in Han numerals or digits + 章, 回, 节, 節, 篇, 卷, 部, 話,
  话, 幕 or 集 ("第一章", "第十二回", "第3話");
- Hindi: अध्याय, भाग, खंड, खण्ड or परिच्छेद + Devanagari or ASCII digits ("अध्याय १");
- Arabic: الفصل, الباب or الجزء + an ordinal word (الأول … الثاني عشر) or Arabic-Indic or ASCII
  digits ("الفصل الأول").
The label alone is a W-44 label.

**W-44 Multi-line and two-part headings.**
- Consecutive heading-candidate lines in the same style that would *not* have fitted on the line
  above are one wrapped heading; join them with a space.
- A **label + title** pair, such as "Chapter 3" followed within 2 × PP by "The Storm" in a
  heading style, becomes **one** heading element, with the two parts on separate lines
  (`<span class="label">` + `<br/>` + title). Its nav label is "Chapter 3: The Storm".
  *(Changed after KOReader review.)* The 2 × PP reach is measured from the label's baseline to
  the **top** of the title (its baseline minus its size): a small label over a much larger title
  has a baseline step well over 2 × PP although the white space between them is small (alice:
  a 10 pt "CHAPTER I" over a 17 pt title, 30 pt apart). The chapter then starts at the label.
  *(Changed in WP-F3.)* The reach is 2 × the largest of PP, LP and the **title's own line
  pitch** (its first baseline step, or its size when it has one line): the white space around
  display type grows with its size, so a 15 pt "CHAPTER 2" sits some 60 pt above the top of a
  28 pt title set on a 33 pt pitch. *Why:* the label and title were two headings, and the
  outline entry "Chapter 2: …" landed on the bare label (nav-on-heading in both sets).

The title is merged with its label, never demoted to a lower heading. *Why:* one nav entry per
chapter, with a readable label.

*(Changed in WP-AP.)* W-841: a chapter word alone is a label, and the nav names the pair by its title.

**W-45 Short pages.** A page whose last body block ends above (the body bottom −
`ORPHAN_LINES` × LP) is **short**. A short page ends with a **soft break** that marks a chapter
boundary, unless the next page starts with an image taller than that remaining space. *Why:* a chapter ending usually leaves white space, which is a strong cue for W-42(e) and
W-49.
*(Changed in WP-AE.)* A last block that runs to within `ORPHAN_LINES` × LP of the note zone's
top fills the page (W-623).

**W-46 Mid-sentence page end.** A page **ends mid-sentence** when its last body text ends in a
letter, `,`, `;` or a hyphen, and no image lies below it. Ignore trailing digits, which may be
an unremoved page number. *Why:* this vetoes weak heading cues (W-42) and drives
W-47.

**W-62–W-77** (lists, scene breaks, notes, tables, contents pages) are also classified in S10;
they are grouped by topic below.

### S12 Cross-page joins (whole book)

**W-1690 Blank form controls.** *(New in WP-FB.)* On a mixed blank form
with at least four displayed widgets, match each checkbox or option to
adjacent printed text and each text or signature field to text beside or
above it. Keep segmented entries under the same label where the source
prints a dash between them. Read across horizontal bands and down each
column within a band. Emit static, accessible marks in the same paragraph
as each label. Skip this path for filled or unsupported controls or if a
label cannot be matched. Widget values are never copied to the EPUB.

*(Changed in WP-FB.)* A repeated number column to the right of dot leaders
identifies a calculation grid. Keep the ordinary table and heading path for
that page. Grouping its prompts as field labels instead merged successive
calculations and removed the section headings from navigation.

*(Changed in WP-FE.)* A horizontal divider may separate two questions
on the left without dividing a field on the right. Join touching strokes at the
same height. Where the divider ends at a continuing vertical rule and both rows
have a clear gutter, finish the left questions before reading the right field
and its qualification. Use one point of tolerance for adjoining strokes.

*(Changed in WP-FT.)* A short identifier sharing a bottom row with
running furniture can interrupt a sentence that continues onto the
next page. Keep it once before the final band of instructions when
that band contains no fields and lies between broad horizontal rules.
Require smaller type in the bottom tenth of the page, letters and digits
in the identifier, and multiline prose continuing in lowercase at a similar
size. Allow normal cross-page joining for that paragraph only.

**W-1691 Keyboard reference cards.** *(New in WP-FB.)* Under successive
wide image banners, a heading row and complete alternating sequences of
actions and bold keyboard combinations identify shortcut cards. Read down
each column, joining source runs within an action and writing each input
as kbd inside the same paragraph as its action. Keep the source banner
pictures. Dashed separators enter the furniture ledger. A single unmatched
row leaves the page on the ordinary path.

**W-47 Continue a paragraph across a page or column.** Join the last body paragraph P of one
page (or column) to the first body paragraph N of the next when all of these hold:
- the earlier page or column is **full**: P ends within `ORPHAN_LINES` × LP of the body bottom;
- P does **not** end a sentence (W-35), *or* P's last line had no room (W-34) and N starts in
  lowercase (any script, Unicode-aware);
- N is not indented (or the book is not indented), or N continues P's list item at its hanging
  indent;
- N is plain text: not a heading candidate, scene break, figure, caption or contents entry,
  and neither side is centred;
- N starts at the margin, within one LP of the usual body top;
- there is no dialogue boundary (W-36(g)).

*(Changed in WP-AU.)* N's first line may start up to 2 × SAME_LEFT_TOL right of the margin (W-921).

*(Changed in WP-AW.)* Past a block set apart (W-640), an outline target (W-920) or beside a hung
margin (W-921), N may open with a capital when P stops in a word or a comma and N is set flush in
an indented book (W-960).

Skip over interleaved image-only pages, full-page figures and note zones: the figure is output
after the joined paragraph. *(Changed after KOReader review.)* A verse block (W-38) that ends a
full page continues into a verse block with the same alignment that starts the next page within
one LP of the body top (no outline target there): the lines, their indents and the stanza are
joined, so a stanza broken by the page is not split in two. Apply the same rule between the last column and the first column
within a page. The tests (full page, indent, top, spare room) are Unicode-aware and ordered
punctuation first. *Why:* paragraphs broken at every page turn are the single biggest quality
gap in a reflowed PDF. Skipping figures and notes matters in non-fiction.

*(Changed in WP-J.)* The column is full when P ends within `ORPHAN_LINES` × LP of the top of the
first float below P's last line that overlaps the column (a figure across the page under both
columns), not only of the body bottom. N's margin is the left of N's own column: the lines of
its segment that start no further left than N's first line minus the book's first-line indent
and `SAME_LEFT_TOL`. The segment runs on past the figure into the band below, whose left column
had set the margin.

*(Changed in WP-BI.)* No join when P's last line had room for N's first word and N opens as a
numbered head or item (W-960's `NUMBERED_START`: "4.102 Witness evidence …", "444 Bratzler, D.
W.", "3 Recommendation 5"). P ended short where a note mark or a closing bracket hid its stop.
*Why:* numbered paragraphs, recommendations and reference entries were glued onto the item
before them over page and column turns.

**W-48 Page anchors.** Before joining, record a page marker at the start of each PDF page's
first text, *inside* the paragraph if it joins. A join never deletes a marker, and neither does
removing a page. *Why:* page markers (W-88) and outline
targets.

**W-49 Chapter boundaries never join.** No join across a short page (W-45), a heading, or an
outline target that falls at the top of the next page.

*(Changed in WP-AU.)* An outline target at the top of page N does not block a lower-case run-on after a sentence left open (W-920).

*(Changed in WP-AW.)* Nor a capital, a number or a quote set flush in an indented book after P
stops in a word or a comma (W-960).

**W-2037 Text set apart that runs on itself.** *(New in WP-HI; S12 `joinPages`; changes W-640.)*
While a paragraph is held, a column or page in other type (a sidebar, or a chapter whose type is not
the book's most common) was passed over whole, and its own sentence was never joined at its next
column or page. Such text that ends with a paragraph of two lines or more in the middle of a
sentence is now held in its turn. The paragraph held first waits (one only, the first), and is
held again once the text set apart has ended whole, or as soon as a segment holds text in its own
type; the end of the text set apart, standing above that, is joined first. The tests of W-47 and
W-640 stay, and the sentence has to be seen running on: the next part opens in lower case, or both
sides of the break are letters of a script without case. A lone small letter before a capital, twice
or more, is a list's bullet and no word. A joined paragraph holds no mark of its second page where another block opens that page (a rule under
the running header), so S15 also looks for a note's raised number in the paragraphs that have lines
on the note's page.
*Origin:* new. *Why:* one label without a stop, held over many pages of a chapter in
larger type, left every sentence there cut at the page turn. *How it could go wrong:* a caption or
an advertisement in small type that stops without a stop is held for one column. References and
labels often end in no stop; without the seen sentence they were joined to the next one. A sentence
that runs on with a name or a number stays cut.

### S13 Hyphenation (whole book)

**W-50 Scope.** Only consider a hyphen that is the last character of a line, including lines
before a page or column break, where:
- the hyphen is `-`, U+2010, or a kept soft hyphen;
- the character before it is a letter;
- the next line starts with a letter.

Mid-line hyphens are never touched. U+2011 (non-breaking hyphen), en and em dashes are never
removed. There is no whole-document pass. *Why:* a whole-document pass turns "heaven-sent" into
"heavensent" anywhere in the book; a line-end rule needs a dictionary (W-51).

**W-51 Book lexicon.** After S12, count every whole word token in body text, case-folded and
NFC-normalised, but excluding the halves of line-end-hyphenated words. Separately, count each
hyphenated compound that occurs *mid-line*. Build the lexicon once per book: the document is its own
dictionary, with whole tokens rather than substrings or stems. *Why:* a substring search on
stripped stems finds almost anything ("heavens" inside other words), which
over-joins.

**W-52 Decide.** Take the line-end word "a-" + "b", and try these in order:
1. **Soft hyphen:** join.
2. **Capital or digit:** if "b" starts with a capital letter, or either half has digits, keep
   the hyphen ("Anglo-Saxon", "COVID-19"). *(Changed in WP-HD.)* In a line set wholly
   in capitals, mostly a heading, the capital says nothing: join, in the menu too, when the book writes "ab" more often than "a-b"
   ("BET-" / "TER"), else keep.
3. **Compound evidence:** if the hyphenated "a-b" occurs mid-line more often than "ab" occurs as
   a word, keep the hyphen.
4. **Word evidence:** if "ab", or "ab" plus a common inflection (s, es, 's, ed, d, ing, er, ly),
   occurs as a word, join.
5. **No evidence:** if both "a" and "b" are words with at least `HYPHEN_HALF_MIN_COUNT`
   occurrences each and "a" is at least 3 letters, keep the hyphen. Otherwise join —
   unless the book does not hyphenate (below), in which case keep the hyphen.

**Book that does not hyphenate.** Count the book's line-end hyphens that reach steps 3–5 (not
soft hyphens, not step 2). If fewer than `HYPHEN_BOOK_WORD_EVIDENCE_MIN` of them are decided by
step 4, the book was set without word breaks (its line-end hyphens are real compounds), and step 5
keeps every hyphen. Skip this test when fewer than 10 hyphens reach steps 3–5.

When the hyphen is kept, no space is inserted. *Why:* most line-end hyphens in fiction are typesetting breaks, so joining is
the default, but real compounds have evidence elsewhere in the book. See Q-03 for adding
language hyphenation patterns.

*(Changed in language round.)* Step 2 also keeps the hyphen when the letters on either side are
Hebrew, Arabic, Indic, Thai or CJK: those scripts are not hyphenated in print, so a hyphen there
is part of the text ("हाथी-घोड़ों").

**W-53 Dashes at joins.** A line ending in an em or en dash, or the next line starting with one,
joins with **no** space if the book's mid-line majority style is unspaced dashes, and with a
space if the majority is spaced. *Why:* it avoids "word— word" in an unspaced book.

### S14 Headings, chapters and levels (whole book)

**W-1630 Section levels in style inference.** Explicit dotted numbers take precedence
over matching type when the direct parent is still active. Recover a parent and its
first child set as two verse lines only with a following sibling heading. A repeated
group in a distinct face between same-level peers can mark unnumbered children.
Do not override outlines or tagged levels. Centred fragments made of figures or
short indexed variables in body type stay text and do not enter navigation.

**W-2038 The heads under a lowered section go down with it.** *(New in WP-HI; W-1630.)* When W-1630
puts "5.1" a level below "5.", every head that stood deeper than it goes down by as much, up to the
next head at its old level or above, or the next one with a later number ("5.2", "6."). *Origin:* new.
*Why:* sections set larger than their chapter's title, whose subheads share that title's type, ended
up below their own subheads.

**W-2140 A running header that nearly says its heading is no heading.** *(New in WP-HI; S14, W-2010,
W-2012.)* The A of "LaTeX" is raised, and in a heading's larger type it can stand on a line of its
own, so the running header above the heading has one letter more. W-2010 then did not know it for the
same title, and W-2012 made it a heading of a level the outline leaves out. Two lines on one page, the
smaller right above the larger, that open with the same number and differ by at most
`AGAIN_MAX_LETTERS` letters left out are one title: the first goes, as furniture. *Origin:* new.

*(Changed in WP-EV.)* W-22 keeps a repeated continuation of a numbered footnote
when it sits immediately below the opening line at the same size and indent.
W-25 keeps an uppercase numbered heading with its own column when a
hanging number reaches just past the single gutter and the opposite column
has text on the same row. An initial capital also occurs in references.
Only use partial spanning lines to join bands across three or more columns.
W-71 ignores a decimal prefix on a wrapped note line. W-1210 keeps a final
indented clause in body type only when the preceding note line ends in a colon,
the bullet uses the learned note size and the body raises the marker. W-118
allows a bold lower-case subsection marker in a chain below a section.

**W-54 Source precedence.** Take heading levels from the first source that is usable:
1. tagged headings (W-15);
2. the outline (W-14);
3. style ranking (W-56).

**W-118 Numbered headings set as lists.** *(New in paper round.)* Before W-54, a one-item list
(W-62, no children) is a heading candidate when:
- its marker is a section number: `1`, `2.1`, `A`, `A.2` or a Roman numeral, with an optional
  final dot;
- its text has at most `HEADING_MAX_WORDS` words and 3 lines and does not end with `. ! ? : ; ,`;
- it is set apart: all bold, or all italic or small capitals, or at least `HEADING_SIZE_RATIO` × B.

The number becomes part of the heading text and the nav label ("2.1 Data"). The outline then
matches it, and W-55/W-56 rank it like any other candidate. *Origin:* new. *Why:* papers number
their sections, and W-62 reads "1. Introduction" and "A. Local Differential Privacy" as list
items, so the outline found nothing to promote.

*(Changed in WP-H3.)* A section head set straight above its first subsection head ("III. DIRAC
LEPTOGENESIS …" over "A. Setup") reads to W-62/W-64 as one item with a nested one-item list. A
chain of one-item lists (each level one item, the deepest with no children) is that many
headings when every item passes the test above; each item's lines start at the line that opens
with its marker. An item is also set apart when its lines are all bold (S11 leaves an all-bold
block's inlines plain, so the inline test missed it), or, in such a chain, when its letters are
all capitals.
A one-item list whose marker is a square ornament (■ ▪ ◼ ◾), with its text in bold, in
capitals or larger, is a heading too, without the ornament ("■ RESULTS AND DISCUSSION").
*(Changed in WP-CH.)* So is one whose marker is a pointer ornament (► ▶ ▸ ➤ ➢) when its line is
set larger than the body (`HEADING_SIZE_RATIO`) and its text has letters; bold alone is not
enough, since the same pointers mark plain bullet items. *Why:* once W-1246 read Wingdings 3's
pointer code as "►", a report's chapter heads set after one became one-item lists, and W-54
then took their bookmarks for list items and dropped them from the contents.

The outline also *creates* headings. For each outline entry, find a heading candidate (or any
paragraph of at most 3 lines) on the target page, or the next page, whose text fuzzy-matches the
entry title at least `OUTLINE_TITLE_MATCH` (case- and punctuation-insensitive, using
token-overlap similarity). Promote it to a heading at the entry's depth. If none matches, insert
an anchor at the target y, or at the page's first block. *Why:* the author's structure is better
than any guess, and anchoring at the heading is finer than the top of the page.

*(Changed in WP-F2.)* Failing the target page and the next, the search goes on to the page
after (`OUTLINE_PAGES_AHEAD` = 2 pages past the target), one page at a time. *Why:* an
outline made before pages were put in front of the text (a cover, a notice) points one or two
pages short of every heading; its entries landed on the paragraphs at those pages' tops.

*(Changed in check round.)* Before anchoring, two more matches:
- **Run-in heads:** a paragraph on the target page (below the target y first) that starts with
  a section number followed by text up to a `.` or `:` matching the entry (with or without the
  entry's own number) at `OUTLINE_TITLE_MATCH` is cut in two: the head becomes the heading,
  the rest a paragraph after it ("2.1. Deterministic estimates. We first recall …").
- **Numbered heads in other words:** the anchor paragraph itself, when it starts with a section
  number (`1`, `2.1`, `A.`, `A.2.`, `IV.`) and matches the entry at `OUTLINE_NUMBERED_MATCH`
  (0.5): the outline shortens or rewords it ("Where is w" for "4.3.1 WHERE IS w COMPUTED?").
- W-56(6)'s title-page rule applies only while no earlier entry is a real heading, and never
  to text that starts with a section number ("3.1 Pretraining", "2. SWE-Lancer").

*(Changed in WP-F round.)* Three more, for entries that landed on body text:
- **Numbered heads left as lists:** a one-item list W-118 passed over for want of bold or size
  (marker a section number, at most `HEADING_MAX_WORDS` words and 3 lines) is a candidate for
  the outline match too: the entry naming it is the evidence ("4. Materials and Methods"). Its
  number stays part of its text.
- **Unnumbered run-in heads:** a paragraph that opens with the entry's title word for word (case
  and spacing aside, at most `HEADING_MAX_WORDS` words), followed by `.` or `:`, or by a space
  and a capital, is cut in two like a numbered run-in head ("Results: We have …", "Disk kernels.
  Let D …", "Background At the turn …" with the head only in bold). "Results show …" is not cut.
- **The anchor is never a rule or a gap** (scene-break, scene-gap): it is the first text block
  at or below the target y, as before, skipping them.

*(Changed in WP-H3.)* Entries that landed off their headings:
- **Figure and table entries get no contents entry.** An entry naming a float (W-54's figure
  and table entries, now also "Tab1") is neither matched nor anchored: it landed on the text
  beside the float. Its children are still walked.
- **A bookmark without the heading's maths.** Bookmarks drop maths ("Without 6 term" for
  "2. Without Φ6 term", "ALP contribution to e" for "1. ALP contribution to μ → eγ"). When the
  title has no Greek letter, maths sign or arrow, the block's text is also tried without them.
- **A head alone on a paragraph's first line.** When the entry's title is the whole first line
  of a paragraph of two or more lines (letters and digits compared, so a join that dropped the
  title's space still matches), that line is cut off as the heading, like an unnumbered run-in
  head; CJK books run a head on its own line into the paragraph below.
- **A bookmark that gives only the heading's start** ("CHAPTER I" for "CHAPTER I JONATHAN
  HARKER'S JOURNAL", the heading at most `HEADING_MAX_WORDS` words, the rest starting with a
  letter after a space or `: . —`) is labelled with the heading's words in the contents.
- **Numbered heads in other words** also take a heading candidate S10 found and W-55 left
  heading-like, and a section number may carry a letter prefix ("S1.1 Proof of Prop. 1" for
  "Proof of prop:noncommute").

*(Changed in WP-H2.)* An XYZ destination's left x is kept. When an entry is anchored at its
target y, only blocks that span that x (from one body size left of the block) are tried first:
in two columns, an unprinted "Acknowledgments" or "References" entry in the right column landed
on the left column's paragraph, which spans the same y. The x counts only on a page where a
block left out sits beside (overlaps in y) one kept: on a one-column page a centred title or
part head off the margin x still takes the entry.

*(Changed in WP-S.)* For papers whose outline is a list of figures or whose headings S9/S10 set
in pieces:
- **Figure and table entries name no section.** An entry whose title starts with "Figure",
  "Fig.", "Table", "Scheme", "Plate" or "Chart" and a number ("Figure 3 Activation kinetics …",
  "TABLE_1") names a float. It is left out (its children counted a level up) when judging the
  outline; a used outline keeps it in the contents.
- **An outline that names no sections is not used.** With figures and tables left out, the
  outline is not used (style ranking, W-56, gives the levels) when fewer than
  `OUTLINE_MIN_ENTRIES` entries are left ("Title", "References"), when at least half of its
  titles are generated ids ("Section_1" … "Section_30"), or when it has fewer than
  `OUTLINE_MIN_ENTRIES` distinct names and those are at most half of its titles (every entry
  the paper's title). Repeats alone (a tagged export's "•", "Note", "Link" entries) do not
  disqualify an outline that names its sections too.
- **A title page carries no body text.** W-56(6)'s title-page rule for an entry naming the
  book's title applies only on a page with no paragraph over 2 × `HEADING_MAX_WORDS` words: a
  paper's title above its abstract is the article's heading.
- **W-55 under a paper's title.** W-55's "top-level matches" are those at the shallowest
  level with two or more matches: under one matched paper title, its sections.
- **Short texts over more lines.** A paragraph of at most `HEADING_MAX_WORDS` words may match
  whatever its line count (a large title set in a narrow column).
- **Headings cut out of verse rows.** When no block matches, one to `HEADING_MAX_LINES`
  consecutive rows of a verse block on the target page (the next page only when the entry
  points below the target page's last text) ("Methods / Study design", a
  section heading over its first subsection; "Competing interest / The authors declare …")
  whose text matches the title at `OUTLINE_TITLE_MATCH` become a paragraph of their own, and
  that paragraph is matched; the rows before and after stay verse.
- **Headings in pieces.** Likewise up to three consecutive candidate blocks on one page, each
  within 2 × line pitch below the one before and each made at least `OUTLINE_TITLE_MATCH` of
  the title's words, that together match the title ("OBJECTIVE CHANGE AND SUBJECTIVE" over
  "CHANGE FROM THE PERSPECTIVE …") are joined into one.

*(Changed in WP-H round.)* Entries that are not sections, and looser title matches:
- **Page and link-back entries.** Before W-54 decides whether the outline names sections, and
  before matching, entries titled "Page 7", "Pg. 2", "…_GoBack…", "Go (back) to …", "Back to …",
  "Return to …" or "TOC" are taken out; their children move up a level. *Why:* agency newsletters
  bookmark every page and every link back to the contents; those 3 dev files got a contents
  list of "Page N" entries on body paragraphs.
  *(Changed in WP-M.)* "Front page N" and "Back page N" too (a report's cover pages).
  *(Changed in WP-F2.)* A word processor's hidden bookmark too: a title of one word that
  starts with an underscore ("_Hlk225932304", "_Toc1234", "_heading=h.zddk2sof71xz"). *Why:*
  reports export these into the outline; each became a contents entry on a body paragraph.
- **Bookmarks on body text.** An entry that no heading matches and that would be anchored gets
  no contents entry when its title has no letter or digit or more than `HEADING_MAX_WORDS`
  words, or when the block it lands on is a printed contents page, a body paragraph (too long
  to be a heading) that starts with three or more of the title's words, or a bullet item or an
  item longer than a heading that starts with its words. Figure and table entries stay (W-54
  lists them on purpose). *Why:* Word's "bookmark every structure element"
  copies paragraphs and list items into the outline (GOV.UK reports with 40 to 480 entries);
  each became a contents entry on a paragraph.
- **Looser title matches.** A title also matches a block when both read the same with spaces
  and punctuation taken out (at least 4 letters or digits: "CON CERNING HEREDI TARY", "1 | I
  NTRO D U C TI O N", which S2 could not close up); when the block's text without a note marker
  glued to its end matches ("Antisemitic incidents²²"); and when a printed label ("Appendix
  A:", "Supplementary B.", "III.A", "S1.1", "3.1.") is on one side only, or on both sides and
  the same ("Appendix A: Training details" for a heading "Training details"). Two different
  labels never match.

Not changed: an "Abstract" or "References" entry on a paper with no printed heading there still
anchors on the paragraph or list (a heading would have to be made up); headings that S16 puts
inside a float region are not seen.

**W-55 Calibrate styles against the outline.** When an outline exists, record the style key
(W-56) of the candidates matched to depth-1 entries. Any other candidate with that style key is
also a chapter heading, even when the outline missed it. Candidates in styles never seen at an
outline level stay as paragraphs with class `heading-like`, which keeps the visual emphasis
without adding nav entries. *Origin:* new. *Why:* partial outlines are common.

*(Changed in WP-AP.)* W-840: an early page with body text is past the front matter once a matched heading came before.

**W-1580 Subheadings below numbered sections.** *(WP-EM, S14, changes W-55.)*
An outline can name the sections and omit all unnumbered subsections. Under a numbered,
bold outline heading, keep a repeated style of bold mixed-case heading candidates one level
deeper. They must be larger than body text and less prominent than their parent (smaller,
or mixed case under capitals), introduce paragraphs and have distinct titles. A lone candidate,
a sentence or a caption is insufficient. *Risk:* repeated bold callouts could look like subheads.

**W-2010 An outline entry with the wrong page.** *(New in WP-HD; S14 `findElsewhere`, `findMatch`,
W-54.)* An outline can point at a page that has nothing to do with the entry: the section moved
after the outline was made, or a part was bound in later. When the page an entry points at does
not print its title at all, and one heading candidate elsewhere in the book is exactly that title
(but for a number before it), the entry opens there. The title has `ELSEWHERE_MIN_LETTERS` letters
or more, stands once as a candidate, and no other entry names it. Of two lines on the page that
match an entry alike, the one in larger type is the heading when the other is set below the body
size: that one is the running header. When two or more headings in the found heading's style have a
higher level than the outline gives it, it takes theirs: an outline with wrong pages nests wrongly
too, and the entries below would be too deep for the menu. The running header right above the
chapter's title says it a second time and stood alone at the end of the chapter before
(`titlesTwice`): when the heading holds all its words, a number of the heading's own aside, the
smaller line above goes, into the ledger as `title-twice`; a number that only the smaller line has
stays, below the heading. *Why:* the menu opened on unrelated text while the heading
stood elsewhere as a paragraph. *Could go wrong:* a title that is also a heading of another section
which the outline leaves out.

**W-2011 Names nobody wrote.** *(New in WP-HD; S14 `junkFree`, W-159.)* Entries named by the
software that made the PDF go, and the entries below them move up: a hidden bookmark ("_GoBack",
"_heading=h.30j0zll"), a link's target ("title_link", "result_box"), a slide without a title
("Slide Number 11"), a list of a page's links ("Active Content List"), a title's markup
("&/title;"). Only a name that the book prints nowhere goes: manuals have sections named "_exit"
and "parse_datetime". The page an entry pointed at is unchanged.

**W-2012 A level the outline leaves out.** *(New in WP-HD; S14 `unlistedHeads`, W-55.)* Many outlines
list a book's chapters and sections and stop there; the headings below them stayed
`heading-like` paragraphs. A style of candidates (W-56's key and the font) that the outline
matches nowhere is such a level when
- it has `UNLISTED_MIN_HEADS` heads or more after the first matched heading, on two pages or more;
- `UNLISTED_SHARE` of them have words of their own, and as many stand right over running text
  (a paragraph of two lines and `UNLISTED_MIN_WORDS` words, or a list), other headings not counted;
- they are not set as the text below them is, do not mostly open with one label and a colon, and
  are not mostly words lifted out of the text beside them (pull quotes).

A head counts only when it is shaped as a title: it opens with a capital, a figure or a letter of a
script without case, ends in no stop, comma or hyphen, and is no caption, formula, address, name in
code, byline or bracketed note, nor the piece of a line whose word is broken off above it or whose
sentence goes on below it: in lower case, or from a full line in the head's own font, which turns to
the text's within the next line (`runsOnInto`; a bold sentence that opens its paragraph). Not a head either: an unnumbered line with
an equals sign between two terms (`FORMULA`); an unnumbered line with words more than `CELL_GAP_EM`
apart that has no text starting within `CELL_TEXT_LINES` of its size below it, or over a row whose
cells start where its own words do again (`cellStarts`), as column heads and
labels of a drawing are (`cellLine`); and one of `TABLE_HEAD_CELLS` or more pieces set alike side by
side (`besideOthers`). A page that prints three or more of the book's other headings is a
contents page and gives none, and a matched heading's words once more are its running header. The
level is one below the matched heading before it that is at least as large, and one more below each
larger unlisted head between them. A single head in a style whose heads the outline mostly lists at
one level (`UNLISTED_MIN_HEADS` or more, no fewer than it leaves out) takes that level when a
running paragraph follows. These heads enter the menu down to `NAV_MAX_DEPTH`. The heads below the
outline's levels start no new page (W-57). The book's printed contents knows better: W-1146 matches
these heads as the text they were, so that a list of figures is not taken for a linked contents
page because one of its titles is also a head, and those that it names take its level and its
place in the menu. The others stay as far below their heading as they were. *Why:* it was the most common fault of headings in
books, reports and papers with an outline. *Could go wrong:* a repeated bold label over text
(a box's name, a contributor's name) becomes a heading; no text is lost either way.

**W-2013 A number missing between numbered heads.** *(New in WP-HD; S14 `numberGaps`, W-43.)*
Headings "2 …" and "4 …" with one line "3 …" between them, in the font and size of the "4": that
line is a heading of the same level, though it read as a list of one item or as a paragraph. At
most `GAP_MAX_NUMBERS` numbers may be missing in a row. The line is whole, ends in no stop unless
the next head does, is the only one between the two with that number, and text, a list or a heading
follows it that does not open with the next number (a list or a transcript does).

**W-2129 Chapter titles told by their numbers alone.** *(New in WP-HX; S14, `chapterSeries` in
`s14-chapter-series.ts`; with W-42, W-56, W-768.)* In a book set in one type a title in the size and
face of the text ("II. The Machine", "XXXII The Treasure-hunt") has no mark but its number. A chain
of `CHAIN_MIN` titles or more, printed in one form and each one number up (`CHAIN_GAP` may be
missing or misprinted), with `APART_MIN_CHARS` between any two and `CHAPTER_MIN_CHARS` in the middle
one of its chapters, is the chapters of the book. A title is a roman number and words that begin with a
capital, or a chapter word and its number, on a line with room for the next word and no stop at its
end; a chapter word with its title under it in centred lines counts too, which S9 reads as verse.
A line closed by dots or dashes and a page number is a contents list's; of two chains with the same
titles, one is a summary, and the longer one, or the one over more text, is the chapters.
They become headings of the level of those of the chain that are headings already, else of the first
level, or the second under parts. A title run into its chapter's first paragraph is cut off it; a block
whose text no longer opens with its first line stays whole. "Chapter 1" on a line of its own takes
the short title under it as the heading, and is its label. A title takes the line under it along when
both are set in capitals, or when the title had no room for that line's first word. Not
in a tagged document; an outline that names only the parts gets the chapters under them. *Why:* the
chapters were in no contents list, and "II. The Machine" was the first words of the text. *Could go
wrong:* long numbered articles of a law or a questionnaire become chapters, which they are.

**W-2014 A reference list goes on through its parts.** *(New in WP-HD; S16 `partEnd`, W-115 and
W-1060.)* A deeper heading inside a reference list ("Laws", "Published works", "Chapter 2") does
not end the list where `REFERENCE_MIN_ENTRIES` or more of the paragraphs under it, and a third of
them, open with a surname and a comma and carry a year. A part of laws or archives stays in the
list when the part after it is such a one. *Why:* W-2012 makes these part titles headings, and the
entries below them would otherwise lose their joined lines and hanging indent.

**W-56 Style ranking without an outline.**
1. Group heading candidates by a **style key**: size ÷ B rounded to 0.05, bold, italic, all caps,
   centred.
2. Discard keys that occur only once *unless* the paragraph matches W-43.
3. Rank the remaining keys by size ratio (descending), then bold before caps before italic.
4. Map the top rank to **h1**, the next to **h2**, and so on, up to `MAX_HEADING_LEVELS`
   levels. Deeper ranks are bold paragraphs.
5. If the top rank occurs fewer than `MIN_CHAPTERS` times while the next rank occurs at least
   `MIN_CHAPTERS` times, the top rank is "Part" level. Keep it as h1 and the chapters as h2.
6. Singletons on the first `FRONT_MATTER_PAGES` pages (title-page text) become class
   `title-page` paragraphs, not headings.

*Origin:* new; no absolute point sizes and no fixed h1/h2/h3. *Why:* the
book's body size is the only meaningful reference, and frequency separates real chapter styles
from one-off display text.

*(Changed in WP-FS.)* Before ranking inferred styles, return a body-size heading consisting
only of an email address to paragraph text. A title mentioning an address still qualifies.
A repeated section label may also share a bold face with a description on the next line.
Keep the label and return the multiline description to paragraph text only with evidence
from a different member of the series. Both labels must consist of the same word and a
number or capital letter. Under each label, the bold body-size text must start within
1.5 line pitches, aligned within half an em and in the label’s font. Require an existing
paragraph under the other label with the same font and first-line width within one em.
W-882 preserves bold text. Explicit tags and outline headings take precedence.

*(Changed in language round.)* With an outline (W-55), a one-off heading style is title-page text
only when no outline-matched heading comes before it; after the first chapter it is
`heading-like`.

*(Changed in WP-S.)* Before step 2, two kinds of candidates are taken out, so they do not use
up the `MAX_HEADING_LEVELS` levels a paper's sections need:
- **Figure lettering.** In a style key whose letters-only candidates (one letter a word, or
  under three letters in all: "A", "A B", "WT"; letters of a script with case only) include one
  that is not a Roman numeral, those candidates are labels drawn on a figure: plain
  paragraphs, as a deeper rank's are.
- **The opening page's display text.** A key used at least twice, only on the first page with
  candidates (one of the first `FRONT_MATTER_PAGES`), never after that page's first paragraph
  over 2 × `HEADING_MAX_WORDS` words, never on a W-43 chapter pattern, and larger than some key
  used on later pages, is a paper's title, authors or affiliations: `title-page` paragraphs.

*(Changed in WP-H2.)* Before levels are given, a key none of whose headings is followed (as
the next ranked heading) by a heading of a deeper key nests nothing. Such a key, ranked above a
key that does nest, takes no level of its own but shares the next key's. Back-matter heads
("Acknowledgments", "References") set in a bolder face than the sections took h1, the sections
h2 and their subsections h3, and the sub-subsections fell past `MAX_HEADING_LEVELS` into bold
paragraphs; reading the bold suffix in more font names (W-59) made that common.

*(Changed in WP-AL.)* Larger front and back matter keys share the chapters' level (W-761), part
keys rank first (W-762), a lone chapter label in its own style takes the chapter key (W-763),
display lines before the contents page join the front set (W-765) and byline keys the lettering
set (W-767).

**W-57 Chapter starts.** A chapter starts at every heading at the chapter level (h1, or h2 under
parts) and at every outline entry of depth 1 or 2. When neither exists, it starts at each W-45
short-page break followed by a heading candidate. *(Changed after KOReader review.)* A chapter
start that directly follows a file holding only headings ("PART I. NUMBER AND MAGNITUDE." then
"CHAPTER I.") does not split the file: no file holds only a heading, and a link to the chapter
lands on a page that shows its text. *Why:* these become file splits (W-86).

**W-58 Behaviours we do not adopt.** We do **not**:
- set a chapter-count target from the word count;
- force page breaks before every short unpunctuated paragraph, which splits books at
  dialogue lines;
- auto-build a nav from link texts.

*Why:* each causes known false splits. A book with no chapter signal either goes to the quality
gate or is split by size (W-86).

### S11 Inline styles (per page)

**W-1642 A negative scalar after equality.** *(New in WP-EW, S11.)* Read an
en dash starting a numeric run just after a separate equals sign as minus.
Leave ranges and punctuation alone.

**W-59 Font-name parsing.** For each font:
1. Prefer pdf.js font flags when the version exposes them (`bold`, `black`, `italic`,
   `isMonospace`, `isSerifFont` via `commonObjs`). Otherwise use the name.
2. Strip any `ABCDEF+` subset prefix.
3. Split the name at `-`, `,`, `_`, camelCase boundaries and digits, and match the parts with case
   ignored:
   - **bold:** Bold, Bd, Black, Heavy, Semibold, SemiBd, Demi, DemiBold, ExtraBold, UltraBold,
     Ultra, Fat, or a trailing standalone `B`;
   - **not bold:** Medium, Light, Thin, Book, Regular, Roman. These override weak bold tokens
     such as "Demi" only when both appear;
   - **italic:** Italic, It, Ital, Oblique, Obl, Slanted, Inclined, Kursiv, Cursive;
   - **mono:** Mono, Courier, Consol(as), Typewriter, Code, Menlo, Inconsolata, Fixed, NimbusMon,
     Source Code, Fira Code;
   - **small caps:** SC, SmallCaps, Caps, Petite, Smcp (see W-109 for synthetic small caps);
   - **TeX names:** CMBX/CMB → bold; CMTI/CMSL/CMMI → italic (CMMI is also maths, W-03);
     CMTT → mono; CMCSC → small caps; the LM equivalents (lmroman10-bold…) the same way.
4. Text flagged as fake bold (W-06) is bold.

*Why:* pdf.js has no style flags on text items, so the font name is all we have.

*(Changed in language round.)* In CJK font names (containing "CJK", "SourceHan", "HanSans",
"HanSerif", or Noto Sans/Serif + SC, TC, HK, JP, KR) the token "SC" means Simplified Chinese, not
small caps.

*(Changed in X4 round, fourth pass.)* "Medi" is bold (URW's abbreviation: NimbusRomNo9L-Medi is
the Times bold of many TeX papers; "Regu" is the roman). A last name part of "T" or "R" plus a
style code is Linux Libertine's: B bold, I italic, BI both, Z semibold (bold), ZI ("LinLibertineTB",
"LinLibertineTI"; a conference template). Their titles and CCS concepts had lost their bold, and
italics were roman.

*(Changed in WP-F.)* Step 1's fixed-pitch flag (pdf.js `isMonospace`, or the `monospace`
family it implies) is not enough on its own: the font is mono only when at least
`MONO_MIN_GLYPHS` (16) of its glyph widths are one width (and nine in ten of them are). pdf.js
sets the flag on any font whose few widths are equal: a typesetter's side font of ligatures and
symbols ("AdvOT…+fb" holding "fi" and "fl", one holding "≥", "=", "±"), a heading font with
one letter ("S"), a TeX font of digits only (CMR5, CMBX9: tabular figures, 10 to 14 glyphs).
Real code fonts list 22 to 82. Mono by name is unchanged, and the TeX names add SFTT and
CMITT (cm-super's and the italic typewriter). Ligature text was already the plain letters
("fi", "fl"), not U+FB01.

*(Changed in WP-H2.)* A name ending in a dot and `B`, `I`, `BI` or `IB` ("AdvOTf32ed098.B")
carries its style in that suffix: `B` bold, `I` italic; the roman has none. A font survey of the
dev sample found 154 `.I`, 133 `.B` and 20 `.BI` names, all from one typesetting system's
subset fonts; their bold section heads had read as body text.

**W-138 Numbered run-in heads.** *(New in WP-H2; S14, style mode, after W-56. W-136 and W-137
may be taken by rounds running at the same time.)* A paragraph is cut into a heading and the
rest of its text when:
- it starts with a subsection number (`2.1`, `3.2.4`, optional final dot) and a capital;
- the number's parent (`2` for `2.1`) is already a numbered heading;
- the head runs to the first `.` or `:` followed by a space, in at most `HEADING_MAX_WORDS`
  words;
- every text piece of the head after the number is bold, or italic (or bold italic);
- at least two paragraphs in the document qualify.

*(Changed in WP-AU.)* A head whose text after the colon is in the head's own style stays whole as the heading (W-923).

The heading's level is one below its parent's; its nav label drops the final `.` or `:`.
*Origin:* new. *Why:* journals set subsections as run-in heads ("2.1. Study Protocol. Thirty-
five rats …"), and the article's own section list and the scoreboard's truth list them as
sections; W-54's outline path already cuts run-ins the outline names. Unnumbered run-ins are
left alone: with no number and parent there is no evidence they are sections and not a bold
lead word.

**W-141 Styled run-in heads.** *(New in WP-H3; S14, style mode, after W-138.)* A paragraph is
cut into a heading and the rest of its text when:
- a heading comes before it in the document;
- it opens with text pieces all bold, or all italic, that run to a `.` or `:` (the stop may be
  in the body face just after them), or with words in capitals (two letters or more) up to a
  `:` ("OBJECTIVES: To identify …"), followed by a space and more text with letters (after
  capitals, a word with a small letter);
- the rest has more than `HEADING_MAX_WORDS` words (a label with a short value is a field:
  "Received: January 25, 2024", "Conceptualization: A. Author.");
- it is not small print on the first heading's page (the front matter's side column:
  "Citation: …", "Copyright: …");
- the head has at most `HEADING_MAX_WORDS` words, starts with a letter that is not lower case,
  and, when italic, has two words or more (one italic word is a name, "Drosophila.");
- the head does not open with a statement or float word (theorem, lemma, proof, definition,
  corollary, proposition, remark, example, claim, conjecture, exercise, problem, solution,
  step, case, note(s), figure, fig, table, keyword(s), abbreviation(s));
- at least two paragraphs qualify, and they are at most half of the paragraphs after the
  first heading (a glossary of bold terms stays text).

The heading's level is one below the last heading before it that is not itself run in; its nav
label drops the final `.` or `:`. Small print counts too (journals set Methods small).
*Origin:* new. *Why:* papers' Methods and case reports set their subsections as run-in heads
("Study selection. We …", "Dados clínicos: …", "Type. …"), and their answer keys list them as
sections; 13 papers had heading recall under 0.5, most for this reason.

**W-60 Emit styles relative to the paragraph.**
- Mark italic, bold or mono only on spans that differ from the paragraph's dominant style.
- A paragraph that is entirely italic, in a book whose body style is not italic, is wrapped in
  `<i>` as a whole. A book whose body font is itself italic gets no italic marks.
- Merge adjacent same-style spans, including across a single space.
- Never style a span made only of whitespace or punctuation, except a dash or quote inside an
  italic phrase.
- Output `<i>`, `<b>`, `<code>`, `<sup>` and `<sub>`; small caps becomes
  `<span class="small-caps">` (W-109).
- Never emit inline font sizes, colours or families.

*Why:* italics carry meaning in fiction (thoughts,
titles, foreign words); stray styled spaces produce ugly output.

*(Changed in WP-F.)* A style starts and ends only at a word edge. A word (a run of letters,
in a script written with spaces) drawn in pieces of several styles takes the style most of its
letters have, the plainer one on a tie; a piece only partly in such a word is split at the
word's edge. Superscripts, subscripts and non-text inlines are word edges. This runs on every
inline list S11 builds, on `linesToInlines` (notes, table cells, figure tails) and in S13 after
a line-end join, which also merges the neighbours of one style ("appar" + "ently"). *Why:* a
ligature or symbol drawn from a side font that reads as bold or mono gave
"identi<code>fi</code>ed"; no author styles half a word.

*(Changed in WP-DV.)* `linesToInlines` merges the neighbours of one style after that vote too,
as S11 and S13 do: a bold maths letter outvoted by the plain one beside it (W-1424 reads a bold
maths italic font as bold) left "<i>u</i><i>c</i>" in a note, one word in two spans.

**W-1470 Keep a maths letter and its script together.** *(New in WP-DZ, S11
`piecesOf`.)* When a single letter in a maths font is followed on the same left-to-right
line by a subscript or superscript, skip the inferred word space if the gap is less than
`MATH_SCRIPT_GAP_EM` times the letter's size. Keep tabs and explicit spaces.
*Why:* the slant of a maths letter can leave a gap that W-08, measuring at the smaller
script's size, reads as a word space. A reader could then wrap the power or index onto
the next line. *How it could go wrong:* a separate raised symbol close to a variable,
such as a note marker, can appear to be its exponent.

**W-1530 Overlapping operator scripts share one place beside their base.** *(New in WP-EG,
S3, S11 and S18.)* When W-1520 confirms the two compact levels of an operator stack in
left-to-right text and the runs touch a base letter, retain that information through the
inline styles. The upper level must contain a mathematical sign that is not a note mark,
and both levels must end within `MATH_STACK_WIDTH_EM` of the base.
The writer puts the letter and both levels in one inline box. The lower level is the
cell and the upper level is a top caption, with every styled run kept in its own level.
The XHTML keeps the letter, subscript and superscript in reading order. The stylesheet
adds the inline layout only when the reader supports inline tables, and only in books
using it. A link, note reference or interruption in the inlines leaves the ordinary
markup in place. *Why:* successive scripts took up different positions, so the
transpose of a matrix looked detached from its index. *How it could go wrong:* a
misidentified stack would move a mark that actually belongs next to the formula.

**W-61 Text rewriting we do not do.** We do **not** italicise abbreviations (etc., i.e.) or
convert `*word*` / `/word/` markers, and we do not inject nbsp indents. *Why:* we have real font
information, and a `/w/` pattern damages "and/or" and paths.

### Lists (S10)

**W-62 Bullet tokens.** A line starts a **list item** when it begins with a marker token of at
most `BULLET_MAX_CHARS` characters, followed by a space or a gap of more than ½ size, and the
token is one of:
- a bullet symbol (• ◦ ‣ ▪ ● ○ ■ □ ⁃ ∙ ❧ ☞ and similar symbols, `*`, `–`, `—`);
- digits followed by `.` or `)`, or enclosed in `()` or `[]`, and *not* followed by another
  digit;
- one or two letters followed by `)` or `.` (a), b.);
- a Roman numeral followed by `.` or `)` or enclosed. A Roman numeral alone also needs its
  neighbouring items to continue the sequence (i, ii, iii…).

*Why:* without guards a lone "I" or "Mix" passes as a Roman
bullet, and a bare digit takes "3 cups of flour" as an item. Our guards stop both.

*(Changed in WP-H round.)* A year, 1500 to 2099, in the digit forms ("(2022)", "2019.",
"[2020]") is not a marker. *Why:* an author-year citation that wraps to a line start ("Yao et
al. / (2022) offers …") cut the paragraph into a one-item list (a preprint); no list in the dev set
numbers its items past a thousand.

*(Changed in WP-BC.)* W-1081: the dingbat bullets ❍ ❑ ❒ ❖ ◻ ◆ ❏ ✓ are bullet symbols too.

*(Changed in WP-AE.)* The mid-sentence guard (a number after a full line that ends no sentence
continues it) gives way when the line above at the item's left carries the marker just before
this one (W-620).

**W-63 Item extent.** The item's **hanging indent** is the left of the first character after
the marker. Following lines within `HANGING_INDENT_TOL` of it are continuation lines, and so
are lines across a page break (W-47). A hanging-indent line that ends a sentence and had room
ends the item.

**W-64 Grouping and output.** Consecutive items in the same region with markers of the same
family (bullets, digits, letters, Roman numerals) form one list:
- numbered families become `<ol>`, the others `<ul>`;
- the item's literal marker is kept in a `<span class="lbl">` and the list has class `marked`,
  which the stylesheet gives `list-style:none` (W-106);
- an item whose left is at least 1 em deeper than the previous item nests inside it, up to 3
  levels.
- *(Changed in check round.)* an item joins the list only in the same type size as the item
  before it (within 10%): "VI. METHODOLOGY" in small capitals after "4) … 5) …", or a larger
  "3. Experiments and Results" after items "1." and "2.", is a section heading.

A numbered "list" that consists of one item, centred or isolated, is a heading candidate (W-43),
not a list. *Origin:* new. *Why:* literal markers survive any renumbering mistake and render identically on every
reader.

### Tables, contents entries, index pages (S10)

**W-65 Tables.**
1. Within a single-column region, a **table candidate** is a run of at least `TABLE_MIN_ROWS`
   rows that each contain at least 2 tab gaps (W-08), with the gap x positions aligned within
   `TABLE_ALIGN_TOL` across rows, and where at most `TABLE_MAX_PROSE_FRACTION` of rows are
   justified prose.
2. Version 1 output: if a renderer is available (OffscreenCanvas, or the main thread renders a
   region on request), output the region as a **PNG snapshot** at `TABLE_RENDER_DPI` in a
   `<figure class="table">`, with the table's text as `alt`.
3. Otherwise, keep each row as its own unjoined paragraph with cells separated by " · ".
4. Never join table rows as prose.

*(Changed in round A.)* A row lines up with any row already in the table, not only the first:
a header of merged cells ("Stand count (plants/plot)") sits over columns the data rows split
further. A short label line with no cells (at most `TABLE_LABEL_MAX_WORDS` words, "Planting
method", "Country") between rows stays in the table when rows follow it; it must end inside the
row-header column (left of the table's first cell column), so a short line of prose is not one. Either one cut a
full-page table into short pieces, read as loose lines between pictures of the rest.

Rebuilding table structure was judged too large for version 1; column validation (W-24) already
rejects tables as columns. *Why:* e-ink readers render HTML tables poorly, and a wrong table
is worse than a picture. See Q-05.

**W-66 Contents-page entries.** A line ending in leader dots (3 or more) and a number, or in a
number at the right edge after a tab gap, is a **contents entry**. Entries are never joined.

**W-67 Index pages.** A page in the back third of the book where most lines are short and end
in page-number lists ("Darwin, 12, 45–47") is an **index page**. Keep each line as its own
paragraph, with no joins and no hyphen decisions. *Origin:* new. *Why:* joined index entries
are unreadable.
*(Changed in WP-S2, W-400.)* An index set with leader dots ("Darwin . . . . 12") is an index
page too; see W-400.

*(Changed in WP-T3.)* S6 reads an index page's columns down, not across. On a page in the back
third, a gap down to `COLUMN_NARROW_GUTTER_EM` splits the page when every column has
`COLUMN_MIN_ROWS` rows and `COLUMN_MIN_SHARE` of the characters, and at least
`INDEX_COLUMN_SHARE` of its lines end in a page-number list after a comma ("Darwin, 12,
45–47"). W-24's characters per row are not asked: index entries are short, so a two-column index
failed them and its rows were joined across both columns. The longest entries reach close to the
next column, so the gap may be narrower than W-23's.

*(Changed in WP-AP.)* W-843, W-850: turnover lines (page numbers, or words at a hanging indent under a line that fills the column) go on their entry; W-844: lines ending in a list's comma count as index lines, page-number lines count as short, and a display title keeps its heading test.

### Scene breaks (S10)

**W-68 Symbol scene breaks.** A paragraph that consists only of 1 to `SCENE_SYMBOL_MAX` repeats of
one non-letter symbol, with optional spaces (`* * *`, `#`, `~`, `⁂`, `❧`), or that is a small
centred ornament image alone between paragraphs, is a **scene break**. Output
`<p class="scene">` with the original symbol, or the image.

*(Changed in language round.)* CJK sentence punctuation (`、。，．！？；：」』）〉》】〕｝`) is never
a scene-break symbol: a typesetter that does not keep it off the line start leaves "。" alone on
a line, and it ends the sentence above.

**W-69 Ornament images.** An image of at most `ORNAMENT_MAX_EM` × `ORNAMENT_MAX_EM`, centred,
alone between paragraphs, is a scene break, even when it repeats across pages. It is an
exception to W-21. *Origin:* new.

*(Changed in WP-FF.)* On a landscape final page after a translation
credit, keep a small linked badge as a picture when the wording below it
links to the same destination. Treating it as an ornament loses the badge
and inserts a scene break in the credits.

**W-70 Gap scene breaks.** A vertical gap between two body paragraphs in the same region of
more than `SCENE_GAP_PP` × PP, and more than 2 × LP, that does not touch a heading, figure,
note zone, or the page top or bottom, is a **gap scene break**. Output
`<hr class="scene-gap"/>`, styled as blank space (1.5 em, no border). The next paragraph not
being indented supports it but is not required. We emit no empty paragraphs. *Why:* readers collapse empty paragraphs, and
readers without CSS still show an `<hr>` as a break.

*(Changed in X4 round.)* A gap with a float region (W-114) of the page inside it, overlapping
the two paragraphs horizontally, is the float's space, not a scene break: display equations
put a bogus break before themselves. For the same reason S16 drops a gap scene break that ends
up directly before or after a placed float (one moved from another column or page). A contents
entry whose block is gone after S16 (a heading drawn inside a float, a dropped gap) points at the
next block still there.

*(Changed in WP-DW, W-1448, W-1449.)* No gap break inside a statement, and none at all in a book of statements and proofs.

### Footnotes (S15, whole book)

**W-71 Split notes.** Inside each note zone (W-33), a new note starts at a line whose marker sits
at the zone's left margin, or at the zone's first-line indent. Other lines continue the current
note, using paragraph and hyphen rules on a smaller scale.

**W-72 Find references.** For each note marker on a page, look in that page's body for the same
token, in reading order:
- as a superscript (W-12);
- for symbols, as plain `*`, `†` or `‡` glued to a word or punctuation;
- for numbers, as a plain number glued to the end of a word *only* when the book's notes number
  sequentially and this number fits the sequence.

Take the first unused match. When the PDF has a link annotation from a marker to the note
(W-103), that pair is taken first and is trusted without the sequence check. *Origin:* new.
*Why:* superscript markers are the common case; the sequence check stops "1984" from linking.

*(Changed in language round.)* Note numbers may be in any decimal digits (`\p{Nd}`):
Devanagari "१", Arabic-Indic "١" and full-width "１" count, in W-72, W-73 and the S8 note-zone
tests, and their values are used for the sequence check.

*(Changed in X4 round.)* **Notes at a chapter's end.** In a book whose numeric notes count up
(the sequence check above), a note whose marker has no reference on its own page takes the first
unused superscript with that marker on the pages from the previous note's page up to its own,
in reading order. Plain numbers are not looked for there. W-73 still validates the whole book.

**W-73 Validation.** The note zones are trusted only if at least `NOTE_MATCH_MIN` of the book's
notes find a reference. Otherwise put the zone text back in place as `class="small"` paragraphs
that never join across pages. *Origin:* new. *Why:* this protects against small-print captions or
epigraphs at a page foot being taken for notes.

*(Changed in WP-GL.)* A note that the file itself links its mark to (W-103) counts as found here,
when the link stands on the note's own page, though the mark is in a drawn table or box and no text
holds it. *Why:* with the short notes back (W-1840) a book with many marks in drawn boxes fell under
the limit, and all its notes lost their links. Notes linked from other pages stand at a chapter's
end: counted here, they took the first note of each chapter out of its list.

**W-74 Notes running over a page.** If the top of a page's note zone has no marker, and the
previous page's last note did not end a sentence, the text continues that note. *Origin:* new.

*(Changed in WP-AF, W-642.)* A zone that continues a note this way must also be set smaller
than the page's other text: the median size of its lines below the median of the other regions'
lines and the lines above it in its own region, by more than `SAME_SIZE_TOL`.

*(Changed in WP-BT, W-1210.)* When S8 found the zone's unmarked top by W-1210 (the previous page
has notes and the lines sit above a referenced marker in the book's note size), S15 joins it to
the previous page's last note even when that note seemed to end a sentence ("p. 13."), unless the
top line is indented as a new paragraph.

**W-642 A running-over note is smaller than the page's text.** *(New in WP-AF; S8; changes
W-74.)* See W-74's change. *Origin:* new. *Why:* in a newsletter set half a point under the
book's body size, every line is "small type"; a figure's labels that ended page 10 without a
full stop left a note "open", and W-74 took whole columns of page 11 (each after a heading or a
byline) as that note's rest. S12 then joined the sentences around them across the page.

**W-75 Output.** References become `<a epub:type="noteref" href="notes#fn-k"><sup>N</sup></a>`.
*(Changed after KOReader review.)* Notes become `<aside epub:type="footnote" id="fn-k">`, each
with a back link, in **one notes file** at the end of the book, in reference order, under a
"Notes" heading, and that file is in the spine with `linear="no"`. A note with no reference stays
at the end of its own file. Keep the original marker text, and use `k` as a book-unique counter.
*Origin:* new. *Why:* KOReader shows a note both in its in-page footnote area and again where the
aside sits in the flow, so same-file notes showed twice (hume). From a non-linear file the note
shows once at the foot of the page citing it, and still opens as a pop-up. See Q-17.

**W-76 Endnotes.** A back-matter chapter titled "Notes" or "Endnotes" stays as ordinary chapter
content in version 1. Superscripts in the text stay as `<sup>` without links, unless the PDF
itself links them to the notes (W-103), in which case the links are kept as ordinary
`<a href>` links (not pop-ups). *Origin:* new. See Q-06.

### Front matter and contents pages (S16)

**W-77 Printed contents page.** A page is a **contents page** when either:
- a paragraph on it matches Contents / Table of Contents (or a localised form); or
- at least `TOC_MIN_ENTRIES` lines are contents entries (W-66) and they make up at least
  `TOC_MIN_FRACTION` of its lines.

A contents page can span several pages; consecutive matching pages belong together. Each entry
is matched to a chapter heading as W-102 describes (the PDF's own link, the printed page number,
then the title):
- if at least `CONTENTS_MATCH_MIN` of entries match, **replace** the page with a linked
  contents page in the same position (W-102), and use unmatched entries as plain text;
- otherwise **drop** the page, since the EPUB nav replaces it and its page numbers mean nothing
  in a reflowed book. The report records the drop (W-111).

*(Changed in WP-S2, W-401.)* The page is no longer dropped when too few entries match: it is
kept as the contents block, matched entries linked and the rest plain, and the report warns
`contents-unlinked`. `CONTENTS_MATCH_MIN` now only sets that warning.

**When there is no outline**, the matched entries also *seed* the heading search: an entry title
found as an isolated paragraph is promoted to a chapter heading. A page detected as
"contents" has heading detection turned off. *Why:* a printed contents
page is a free, author-made chapter list. Dead page numbers look broken on a reader.

**W-78 Other front matter.** The title page, half-title, copyright page and dedication stay as
they are, kept centred if centred and in their own short blocks. Each short page before the first
chapter ends with a soft break (W-45), which W-86 turns into its file splits. *(WP-M: the size limit
`FRONT_MATTER_SPLIT_KB` (20) for splitting front matter was never read and was removed.)*
*Why:* readers
expect front matter to be present but compact.

### Images, figures, cover (S16)

**W-79 Image filtering.** Drop these images:
- **page backgrounds:** an image covering at least `BACKGROUND_AREA` of the page with text drawn
  over it;
- repeated furniture (W-21);
- **tiny images:** below `MIN_IMAGE_PX` on either side, or below `MIN_IMAGE_AREA` of the page,
  unless they are ornaments (W-69).

A very thin image (aspect ratio above `RULE_ASPECT`) is a rule. It is used as a note-zone
separator (W-33) or a scene-break cue, and never output. *Why:* background tints and rules are common in modern PDFs.

**W-1700 Copyright marks.** *(New in WP-FC, S16.)* A small horizontal
badge immediately to the left of a copyright line belongs with the notice.
Allow it below the area cutoff, keeping the minimum pixel dimensions.
Place it before the notice without consuming the linked text.


**W-1701 Marginal graphics.** *(New in WP-FC, S16.)* On a two-page leaflet
with a repeated masthead, a pair of footer graphics and the next masthead
can interrupt a section ending one paragraph into the second page. Move
these uncaptioned graphics together to the following heading boundary.


**W-1702 Stacked illustrations.** *(New in WP-FC, S16.)* A narrow vertical
image may overlay only part of the drawings behind its repeated labels.
When they align and repeat at equal intervals, use half the pitch beyond
each end label's centre and trim away the neighbouring left text at the
gutter. Keep the original box when the spacing does not agree.


**W-1703 Duplex cards.** *(New in WP-FC, S14.)* Two matching lower-page
cuts with a central divider can identify paired tear-off cards. Require
repeated reverse instructions, aligned empty fields with distinct right-
to-left labels, and no crossing text. Group the right front with the left
reverse and the left front with the right reverse before forming chapters.
Use the nearest box centre to join wrapped labels across verse groups.
Retain one static write-in space per label as in W-1690.

**W-80 Placement and size.** Insert each figure into the block stream of its region, before the
first block whose top is below the image's top, within its column.
- An image whose height is at most 1.5 × the line height and which sits inside a text line
  becomes an inline `<img>` in that line.
- A figure's width is a percentage of the **region** width (not the page), capped at 100 %.
  Images narrower than half the region keep their relative width; others get 100 %.
- An image-only page (W-01) becomes a figure in its own block, with page breaks before and
  after.
- Re-encode images to JPEG or PNG. Downscale anything longer than `MAX_IMAGE_PX` on its long
  side.

*Why:* e-readers support only a few image formats, and large images hurt
older Kindles.

*(Changed in round A.)* For a float, a block is in its column when it overlaps the float
horizontally, or ends left of it with no other block of the page starting in between (a short
"and" or "where" at the margin left of a centred equation). A paragraph that turns the column
(W-49) is measured by the part read in the float's column, not by its whole box. The equations
under such a line went to the end of the page, and the prose around them read as split. An
equation with nothing below it in its column (at a column's foot) follows that column's last
block, before the next column; and S12 does not join a paragraph across a column or page when a
display equation lies below its last line in its column: the text after the equation starts anew
(a preprint's "and" was joined to the next column's "This form…").

**W-81 Captions.** A paragraph within `CAPTION_MAX_GAP_LP` × LP directly below an image (or above
it, for tables) that either starts with Figure / Fig. / Plate / Table / Map / Illustration, or is
smaller than B or centred under the image within its width, is the image's **caption**. Output
`<figure><img/><figcaption>…</figcaption></figure>`. Captions never join prose. *Origin:* new.
*(Changed in paper round.)* A float's caption (W-114) is found by its label ("Figure 3", "Fig. 3.",
"Table 2:", "Algorithm 1", "Listing 1") at the start of a line, *(changed in WP-D)* an appendix
number with a stop after its letter too ("Table F.1:", "Figure A.2"), and runs until a gap or the next
caption. Its lines start their own paragraph (a hard boundary in S9); if a paragraph still holds
other lines too, S16 cuts the caption's text out of it and keeps the rest as prose.
*(Changed in WP-E.)* The pieces of a caption line's row that follow it within 1.5 B (the reach
that keeps a caption from starting right of other text) are the caption's too: "TABLE 4", "|"
and "Univariate logistic …" are three pieces on one row, and only the label was the caption, so
the rest joined the paragraph before. A paragraph that turned a page finds its caption by each
line's own page, not the block's first page; the prose it keeps drops the caption's lines.
*(Changed in WP-E.)* A label set apart by its face alone, with no colon or stop after the number,
starts a caption too: the bold runs that open the line are exactly "Table 1" (or another label),
and plain text with letters follows ("**Table 1** Conventional breast cancer …", in a medical journal).
Prose that names a table ("Table 1 shows") is not set in bold.

**W-1670 One caption per image.** *(New in WP-EZ, S16.)* A pair of adjacent
photos below the same paragraph can be mistaken for one figure. Require a
different numbered caption aligned below each image. Keep subsequent caption
lines within the corresponding image width. A common caption leaves the pair
together.


**W-1671 Vector panels with one caption.** *(New in WP-EZ, S16.)* For aligned
panels under one centred figure label in East Asian text, keep the panels
in one picture. A separator between paths can divide the legend words from
their keys. Use the text column's edges when they line up with the panel
group so labels drawn as outlines survive.


**W-1672 Captioned line charts.** *(New in WP-EZ, S16.)* A standalone figure
number followed by a bold title can introduce a chart with few vector paths.
Require a horizontal axis, several aligned numeric ticks and a wide plotted
stroke above it. Keep the ticks, units and series in the picture, stop before
the notes, and keep the title with its label. A section title alone does not
suffice.


**W-1673 Numbered captions above a drawing.** *(New in WP-EZ, S16.)*
An explicit numbered figure title centred directly above a drawing belongs
to the drawing. Keep both lines together and make the title its alternative.


**W-1674 Layered graphics.** *(New in WP-EZ, S16.)* When a smaller image
is inset inside one backing image, occupying most of both dimensions and
without other content centred there, draw the two layers as one region.
This keeps the visible border, rather than emitting two copies of the
foreground. Leave sheets of thumbnails and text laid over pictures alone.


**W-1675 Overlaid photo credits.** *(New in WP-EZ, S16.)* When one explicitly
credited photo holds one other paragraph, read those paragraphs directly
after the photo. Preserve their block and link identities. Keep a photo
beside it ahead of a nearby inset illustration. Avoid text-heavy backgrounds
and do not infer credits from unrelated text.

**W-114 Float regions.** *(New in paper round.)* After S5 and before S6, find on each page the
rectangles whose text does not read as prose, and output each as a picture of that part of the
page (rendered, not extracted):
1. **Captions** (W-81) are found first. *(Changed in WP-FR.)* A figure caption directly
   below a non-repeated picture at least 6 B wide and 4 B tall belongs with the picture
   when the gap is at most 1.5 line pitches, the photo covers at least half the caption width,
   no text intervenes and the image has no overlaid multiword labels. A ruled frame below it or enclosing only the caption text leaves
   it for the picture. If an entire list belongs to that caption, recover the original panel letters from its lines (W-62).
   Use all joined caption paragraphs for the image description.
2. **Ruled tables and boxes:** horizontal rules with the same extents, cut at prose lines, form a
   stack. *(Changed in WP-E.)* Rule pieces end to end on one height (within 1 pt: a rule
   drawn under each column in turn) are one rule first; each piece alone made a table one
   column wide. A stack next to a Table / Algorithm / Listing caption is a float; with no caption it
   needs 3 or more rules and must be at most 0.6 of the page tall. Rules beside a running head or
   footer belong to the furniture.
3. **Graphics:** vector paths and images closer than `FLOAT_CLUSTER_GAP_EM` × B are clustered
   (overlapping clusters merge); a cluster is cut at running prose lines into bands. A cluster
   needs `FLOAT_MIN_PATHS` paths or an image, and `FLOAT_MIN_WIDTH_EM` × `FLOAT_MIN_HEIGHT_EM` B.
   It is rejected when it is boxed prose, when uncaptioned it holds more than 60 words or bleeds
   off the page, or when it is a small ornament. A plain picture with no vector work stays an
   image (W-80). Short labels within `FLOAT_LABEL_REACH_LP` × LP (tick labels, legends) join it.
   *(Changed in WP-F3.)* **Display type over a backdrop.** In an uncaptioned figure, a line
   set at `DISPLAY_TYPE_RATIO` (1.5) × B or more, with a word of three letters and more
   letters than digits, is display type: a heading laid over a banner, a tint or a photo (a
   chapter opener, a "Foreword" on a coloured band), not one of the picture's labels. It stays
   text. A figure left with no text and no image is only that backdrop, and is not made.
   Otherwise the heading stays text only when it sits above all the picture's labels and the
   picture has no raster under it; the figure then starts below the heading, so its crop
   neither holds nor cuts it. A heading over a photo, or among the labels, stays pictured
   (taking it out left it both in the crop and as text: display-text and bleed). A big
   figure in an infographic ("45%") stays in the picture. *Why:* figure labels are set at or
   under the body size; 1.5 em is display size, above every level of running heading the body
   sizes in the sets use. These headings went into the picture, so the outline entries that
   named them landed on the paragraph after it (nav-on-heading: front-matter and chapter
   openers in book and report publishers of both the dev and the new-publisher set).
   *(Changed in WP-E.)* A label never stretches the box over a prose line (W-114's prose test)
   not already inside it: a figure set beside the text with a display equation above it took the
   equation's pieces, reached into the next column and swallowed the wrapped prose.
   *(Changed in WP-E.)* A captioned drawn table takes in its notes the same way, but only small
   type set under its last rule (a source line "https://doi.org/….t001", "Abbreviations: …"),
   never beside it.
   An uncaptioned figure within 3 B across or 1.5 LP down of a captioned one, with no prose
   between, is a sub-figure and merges into it.
   *(Changed in WP-E.)* Overlapping candidates merge, but a table guessed from its rules alone
   takes in an uncaptioned figure only on the terms a rule stack is widened by a cluster: the
   figure lies over it for more than half its width. An encyclopedia infobox's ruled rows met a
   cluster that reached across the page by the link underlines in the prose beside it.
4. **Unruled tables:** a captioned block of short cells in aligned columns.
   *(Changed in WP-E.)* A row whose words all sit right of the caption's end belongs when it
   lies under the rows of cells taken so far (a table wider than its caption, a cell's third
   line in a far column); before, the gap it left ended the table.
5. **Display equations** (W-92) among the lines left.

Lines inside a float get `furniture: "float"` and the float's id, so no later stage sees them as
text; the caption stays text. *(Changed in check round.)* A numbered all-bold section head
("A.6. Task Curation Criteria") as the region's top line, alone on its baseline, is not the
float's: it stays text and the region starts below it. S16 renders each float at `FLOAT_RENDER_SCALE` px/pt (long side at
most `FLOAT_MAX_RENDER_PX`), padded `FLOAT_PAD_PT`, as PNG (line art) or JPEG (when it holds a
raster image); several floats on one page come from one render of their union. The figure
replaces its caption's block (`<figure class="float-{kind}"><img/><figcaption>`), or with no
caption goes into its column by its top. Tables, algorithms and equations are sized in em (box
width ÷ B) so they keep the page's type size; figures in % of the column. The alt text is the
caption, or the float's own text. Images that the extractor finds inside a float are not output
again. Without a renderer, no floats are made and the text stays. *Origin:* new. *Why:* papers are full of plots, tables
and displays whose text is unreadable as paragraphs; a crisp picture with its caption is what a
reader needs.

*(Changed in X4 round, fourth pass.)* A figure or table is drawn at least `FLOAT_ZOOM_PX` × its
share of the column across (about twice what a ~1024 px reader shows), still with the long side at
most `FLOAT_MAX_RENDER_PX`, and the raised scale stops at `FLOAT_ZOOM_MAX_AREA` px² (never below
the base scale): a big plot is already legible zoomed, and raising every figure to 2048 px more
than doubled a paper's size (3.5 → 8 MB), past what mail delivery takes. A shared render is
reused only when its scale is at least the float's. At
3 px/pt a page-wide, thin diagram was 933 px across, and a reader's image zoom (KOReader's
long-press) showed its labels blurred; it is now 1859 px. Equations and algorithms keep the
base scale: they are shown at the page's type size, not zoomed.

*(Changed in fix round.)*
- A ruled grid with no caption, taken for a table only from its look, is grown over the labels
  around it; when a "Figure N" caption is then nearest, it is that figure (with the labels), and
  it can join the sub-figures beside it like any uncaptioned figure. The axis numbers and
  sub-labels of a conference paper's Figure 2 ("1 0.5 0", "Layer Number", "(c) Dp: …") had been left as loose
  text above Figure 3.
- A line with two or more gaps wider than 1.5 em between its runs is a row of cells, never
  prose, however many words it has: a table's data rows ("8.0%  15.9%  23.9%  176 …") no longer
  stop the table at its header.
- A caption ends at a horizontal rule at least 0.8 of its lines' width (not a link's
  underline): the line under a table's top rule ("IC SWE") is the table's, not more caption.

*(Changed in WP-B.)*
- **Text tints are not graphics.** A filled path at least 12 B wide with text lines centred on
  it (at least one word, no line a row of cells), with no image and no other path on it but
  thin border and corner pieces (`FLOAT_TINT_THIN_EM` × B thick, or no bigger than twice that
  either way), is the shading behind a panel of text; it and its border are left out of the
  graphic clusters. A journal first page's shaded title banner had clustered with the journal logo
  beside it into a figure that took the title, the authors and the abstract (12 bleeds on the
  dev set), and a government report's shaded "key findings" panel became a picture.
  A fill stays a graphic (as before) when any of these holds, each seen to harm when dropped:
  - another fill of the same left and right edges lies just above or below it (within the
    taller one's height plus LP): a table's banded rows or stacked cells. One paper's tables
    became body text, B fell from 10 to 9, and S6 then read a two-column page as one column,
    interleaving the lines of two paragraphs (the word-count check could not see it);
  - three or more lines on it share a baseline (within 0.5 B): a table's header row;
  - an image lies on it or touches it: a photo's name bar or backdrop;
  - it reaches off the page: a bled band is page design;
  - a text line outside it is level with it: a shaded sidebar beside the columns.
- **Caption row pieces by any run.** A caption's row piece (WP-E) is taken when its size, or the
  size of any of its runs, is within 0.6 pt of the caption's: S3 sizes a line by its script when
  the line starts with one ("Figure 3 …ᵃ"), and a caption piece of that kind had stayed in the
  equation below it.

*(Changed in WP-H2.)* The prose test that cuts a rule stack measures each line between the
rules against the width of its own column (the text frame at its middle), not the rule's
width. Two columns of body text between a table's rules at the top of a page and another's at
the foot are prose; measured against the page-wide rule, no half-width line was, so both tables
and everything between them, headings included, became one page-high picture.

*(Changed in WP-O.)* A line with a cell beside it on its row (a line on its baseline, apart
from it, that is not prose itself: a figure, a word or two) is no prose for this test. A ruled
table whose rows hold a label wrapped over two lines beside its figure, or a column of
sentences beside its labels, had each row's lines measured against the frame the labels make;
the stack was cut at every row, the table found for its first rows only and the rest drawn as
pictures or read across.
The cell is measured against the narrower of its own frame and the label's: in two columns
between page-wide rules, a column that holds no frame of its own (it falls back to the whole
page's) is not taken for cells beside the other column's prose.

*(Changed in WP-O2.)* Nor is a short line that is a column's own: one with a prose line (in the
same narrower frame) starting at its left edge between the same rules. A paragraph's last line
or a heading in the right column beside the left column's prose is no cell. Two tables over
two columns of a paper's text again split at the text; before, the stack ran from the first
table to the second, no table was found and the page read as one column of mixed rows.

*(Changed in WP-O2.)* Captions beside text. (1) A caption starts its row when nothing lies just
left of it *on its baseline* (within half its size): the column of text beside a figure, at its
own pitch, shares the caption's S3 rows but not its baselines, and hid the caption, so the
figure went uncaptioned and its caption read inside the text. (2) A caption's row pieces in its
own size lie on its baseline (within a quarter em, as W-24's shared baselines): the next
column's line 3 pt lower was read into the caption. (3) A figure's label is never a paragraph's
last line: a short line under a 12-em line of a column, at its left edge and within 1.6 line
pitches. Without (3), the column's last line just above a picture became its label and the
picture then climbed the column line by line. (4) S6 reads such a caption whole: when its lines
weave with other lines in a region (the text beside its figure, or the caption of the figure
beside it), it is read at the first paragraph break among the lines beside the figure and its
caption (a sentence end followed by an indent or a short line; the region's start counts), else
after the last of them (`captionsWhole` in s6-reading-order.ts). S6 also no longer joins pieces
of two captions on one row into one line.

*(Changed in WP-T, round 2.)* The prose test used by W-139 and W-140 also takes small print set
in columns (references, notes at 7.5 pt under 10 pt body) as prose: a line of
`FLOAT_PROSE_MIN_WORDS` words or more that fills 0.6 of its column, or of half that many that
fills 0.85 of it (a justified line of a narrow column), measured against the columns its own
type size makes. Without it a references page in two columns, a number column beside each
entry, read as a three-column table.

*(Changed in WP-R.)* A caption's row pieces (WP-E) never take in a piece that starts a caption itself: two tables side by side with their captions on one row across a gutter under 1.5 em ("Table III. …" | "Table IV. …") made one caption across the page, and the left table then grew over the right column's prose.

*(Changed in WP-AH, W-680.)* The painted paths a region grows over are the parts their clip
leaves on the page, so a chart clipped to its axes is boxed by its axes, not by the bars and
lines drawn far past them.

*(Changed in WP-AH, W-681.)* A figure's cluster and its label growth leave out a filled panel of
the page's own text beside it (body-size running text or a row of table cells); see W-681.

*(Changed in WP-DW, W-1440, W-1457.)* A figure reaches its caption past its panel labels, and a caption line runs on past a tall line.

**W-1590 Compact unruled tables.** *(New in WP-EN; S16, after W-139 and W-240.)* Where the
line builder groups short cells, look inside the runs for the same column gutters used by
W-130. A rectangle of at least `TABLE_MIN_ROWS` rows and columns needs consistent edges,
a data column, and either a heading row of words or a column of named row labels. A word
header also permits short symbolic cells and already-separated cells. Leave drawings,
unlabelled aligned formulas and likely contents rows alone. Accept the rectangle only when
the ordinary text-table builder returns every cell on its own row with the same source text.

*(Changed in WP-ET.)* Keep the first row as data when the rectangle passed on row
labels alone. Treating those measurements as headings repeated them on small screens.
Under W-47, keep a headerless table below the last line in its column ahead of a new
paragraph on the next page or column. Joining across the rows moved them past the
next caption. Allow a lower-case continuation so ordinary prose can still run on.

**W-139 Tables found by their geometry.** *(New in WP-T, round 2; S16, step 3b of W-114.)* A
table with no caption the pattern knows ("Table 4 Baseline characteristics", with no stop after
the number) and no rules is found from its rows. On the lines no other float holds, take S3's
rows top to bottom. A **cell row** has three or more pieces, none prose in its own column, each
at least 1.5 em (W-114's cell gap) from the one before: S3 also cuts a loose justified line at
its word spaces, about one em apart, and those pieces are not cells. A run starts at a cell row
and goes on over rows at most 2.5 × their type size apart; rows with fewer pieces (a group label,
a header over merged columns, a cell's second line) stay in it when they lie within the run's
extent (± `TABLE_ALIGN_TOL` em), are not prose and start no caption, and a cell row follows. The
run is a table when it holds at least `TABLE_MIN_ROWS` cell rows each with two or more pieces
whose left or right edge lines up (within `TABLE_ALIGN_TOL` em) with an edge that half the cell
rows (and at least `TABLE_MIN_ROWS`) share. Not tables: a run where most pieces end in page
numbers (an index page), or whose cell rows all end in whole numbers that go up (a printed
contents page). Such a table found over a figure is the figure's labels (tick rows): when they
merge the figure keeps its kind. When its cells make no grid (W-130), it is drawn as a picture
only when over half its pieces are numbers; otherwise (a grid of news teasers in narrow
columns, set with no word spaces) its lines stay text. A run never crosses a caption, and a run that reaches into a float already found is left to
that float (W-140 takes in its rows): a second table beside it would merge with it. The table is then written by W-130 (cells) and W-135 (fit),
never as prose.
*Origin:* new. *Why:* word-order's biggest PDF class was table cells read row by row into
paragraphs ("1 001 live preterm"); most of those tables had a caption with no stop after its
number, or none.

*(Changed in WP-R.)* The text of the column beside a table is no cell. A piece that lies in one of two side-by-side columns while the rest of its S3 row lies wholly outside that column, in another size than the rest of the row, and within two line pitches of prose in its own column (or of another such piece) is that column's text (a paragraph's last line or a heading on a small-print table's rows): W-139 and the caption step (`cellTable`) leave it out, and a run of table rows goes on past rows wholly in such a column. Before, a table in the right column took the left column's heading and paragraph ends, and the whole left column between them, into its picture (`columnTextBeside` in s16-floats.ts). A table set across both columns keeps one size in its rows and is not touched.

*(Changed in WP-T3.)* A run whose row just above or just below, at the text's own pitch, holds
full lines of words (at least half `FLOAT_PROSE_MIN_WORDS`, at least 0.85 of the run's widest
piece at the same left) in two or more of the run's columns is a page's running columns, not a
table. *Why:* in a three-column magazine page a pull quote cut each column's lines short on a
few rows; those rows passed as cells, the table took them out of all three columns, and the
columns read across that stretch.

*(Changed in WP-CR.)* The caption step stops at rows that read as prose in two side-by-side columns (W-1265).

**W-240 Tables of wrapped cells, found by how their rows start.** *(New in WP-G2; S16, step
3c of W-114, after W-139; `wrappedTables`.)* A table with no rules and no caption whose cells
hold a few lines of text each (an options table in an impact assessment, a question bank)
fails W-139: each cell's lines fill their column like a column of prose. On the lines no other
float holds, take a **head row**: an S3 row of three or more pieces a tab gap (1.5 em) apart.
Its pieces' left edges are the columns. The run goes on down S3's rows while every line keeps
the head's size (± 0.6 pt), starts at or right of the first column, starts no caption, crosses
no column's left edge (unless a run of the line starts there: S3 joined two cells), and follows
the row above within 2.5 line steps (1.2 × size each); no caption line lies between. In each
column (a line belongs to the column it starts in), a line **starts a cell** when it is the
column's first, or it starts at the column's edge and either the step from the line above is
`WRAP_START_STEP` times the column's own smallest step, or the line above hangs an em right of
it (an id column's wrapped lines). A row **starts a table row** when three or more columns
start a cell on it. The run is a table when at least `TABLE_MIN_ROWS` rows start a table row,
`WRAP_SHORT_ROW_SHARE` of the rows from the first such row to the last hold fewer pieces than
the head (cells wrap to different depths), and at most half its lines are index entries. Like
W-139's tables it is `geometric`: with no grid (W-130) it stays text.
*Why:* such tables were read as text with their cells interleaved row by row (W-24 rejects the
narrow first column, so the page is one column); the word-order check counted 20–30 broken
joins per file on the dev set (an impact assessment's options table, a paper's question-bank
appendix). Columns of running text start a paragraph in three columns on one baseline only by
chance, while every row of a table does; and running columns share their baselines, so few of
their rows are short of pieces. *Origin:* new.

**W-260 An older edition's page markers come out of the text.** *(New in WP-I; S5,
`oldPageMarkers`, after W-125.)* A reprint of an older edition often keeps that edition's page
numbers beside the text, in braces or brackets ("{x}", "{195}", "[iv]"), floated into the
margin. S3 puts such a marker on the line it sits beside, so it stands mid-sentence in the
book ("only{x} took"). A **marker** is an arabic (1–4 digits) or roman number (one case) in
braces or brackets, alone, set apart from the text by place: either a run at most
`MARKER_MAX_SIZE` of its line's size drawn over another run of that line (inside the run's
extent), or a line that is the marker alone, no bigger than the body (W-17's size test), at
the page's outer text edge or beyond it (within an em of the 5th/95th percentile edges of the
page's lines of words), `MARKER_CLEAR_EM` clear of any other line on its row. Read through the
book, arabic and roman markers each rise (`MARKER_RISE_SHARE` of the steps from one to the
next), there are at least `MARKER_MIN_COUNT`, and they stand on `MARKER_PAGE_SHARE` of the
book's text pages (a notes section's labels, alone in the margin, gather on a few pages);
otherwise none is taken. A marker run is
cut out of its line (the line's text and box are rebuilt from the runs left, and the run after
it takes the marker's space) and becomes a line of its own on the same row; marker lines are
furniture of kind `page-number` under W-260, so the drop ledger (W-150) records each one.
*Why:* in the reprinted classics of the dev set the markers broke about 700 joins in two books
(the word-order check), and they are no part of the text: a reader of the new edition has no
use for the old edition's page. A footnote call follows its word and overlaps no run; a note's
label sits a word space from its note; citations in brackets sit in body type inside the line.
None of them is drawn over the text it sits in, and calls numbered per chapter or per page do
not rise through the book. *Origin:* new.

**W-261 A short caption beside the text is tied to its picture.** *(New in WP-I; S16, in
`detectFloats` before S6, `sideCaptions` in `s16-side-captions.ts`; S6 `captionsWhole`.)* A
picture set beside a column of text, with a caption of a line or two under it, shares the
column's rows; the caption is too short to be a side column (W-23 asks `COLUMN_MIN_ROWS`), so
S6 read it into the text line by line. A **picture** is a page image (not a mask) or an empty
drawn frame (a path box with no text inside; a picture that did not print leaves its frame),
`SIDE_PICTURE_MIN_EM` ems or more each way (em: the page's median line size). Its **caption**
is a block of at most `SIDE_CAPTION_MAX_LINES` lines that starts within `SIDE_CAPTION_GAP` of
its size under the picture (or ends that close over it), each inside the picture's width (an
em of slack), following each other within `SIDE_CAPTION_STEP` of their size at one size, with
nothing else inside the picture's width on its rows, and with text beside it on its rows,
wholly to one side of the picture, every piece of it `SIDE_CAPTION_SMALLER_PT` or more larger
than the caption. The block's lines get a caption id (`Line.caption`, no float behind it):
S7 leaves them out of its statistics, S9 keeps them a paragraph of their own, and S6's
`captionsWhole` reads them whole. With no float behind it, a caption that finds no paragraph
break among the lines beside it waits for the next break after them (else the region's end),
so it never cuts a sentence of the text beside it. Geometry and type size only, never wording.
*Why:* two-line captions beside a column of text (printed encyclopedia articles) were woven
into their paragraphs, breaking its joins; a caption in smaller type under a picture is the
picture's, and the text beside it is its own column. *Origin:* new.

**W-262 A caption ends where a paragraph starts.** *(New in WP-I; S16, W-114's
`findCaptions`.)* A caption's reach went on down every following line at its size and pitch
that overlapped it, so a caption set in the body's size, right above the column's text, took
the rest of the column ("Figure 3. …" and every paragraph under it). The reach now also ends at
a paragraph start: the caption's last line ends a sentence and the next line starts
`CAPTION_INDENT_EM` or more right of the line under it (a first-line indent). A caption's own
lines start flush with each other or hang the other way. A figure whose caption sits under
it also ends at that caption: when body-size lines of `FLOAT_PROSE_MIN_WORDS` words or more lie
inside the figure's box below the caption, the box stops at the first of them and they (and the
lines under them) stay text; before, such lines were kept only by being taken for caption. *Why:* body text marked as caption
leaves the statistics and moves with its figure; on a paper's page the whole column after the
caption read in the wrong place. *Origin:* new.

**W-270 Limits stacked on a big operator in a line stay with it.** *(New in WP-J; S3, W-11's
`clusterWithHanging`, `stackedLimit`, `looseSigns`.)*
- **Stacked limits:** a small run whose middle lies across a hanging big operator (∑ ∏ ∫ ⋃ …,
  not a bracket) attached to a row, and whose box starts within `LIMIT_STACK_GAP_EM` of the
  sign's size under the sign's ink (or ends that close over its top), is the sign's limit
  (`\sum\limits`, or a display-style sum inside a sentence). It joins the sign's row before
  any other small-run test, placed at the sign's end so it reads straight after the sign; W-12
  sets it as a subscript or superscript, the lower one first, and it never sets the line's
  reference baseline. *Why:* the limits under and over an inline sum made lines of their own
  ("k=0" between two lines of the paragraph), or the lower one joined the line above as a
  superscript ("Substituting i=1"); the display-text check counted them as maths set as text.
- **Unmeasured signs:** a TeX extension font embedded as a Type 3 font has no glyph boxes
  pdf.js can read, so its "X" (display ∑) gets a letter's box over its baseline and failed
  W-11's hanging test: the sign and its upper limit made a line ("Xk+1"). A single P–Z letter
  in a font that draws only such letters on the page, alone on its baseline, with a small run
  stacked on it as a limit (its foot within `LOOSE_LIMIT_FOOT_EM` of the sign's baseline, or
  its top `LOOSE_LIMIT_UNDER_EM` under it), now goes through W-11's row search like a hanging
  sign; its box is set to hang and it reads as the sign it draws. With no row's axis under its
  top it stays where it was.
- **Radicals:** the extension font's "p" to "t" (radical signs, smallest to largest), drawn
  hanging in a maths font, read as "√", as W-180 reads its "b" to "g" as wide accents. *Why:*
  a lone "p" over "(h − X)" made a line of its own, read as a letter, and bled into the
  display picture above it.
- **A display wider than a frame of displays (S16, `equations`):** a display row that sticks
  out more than an em on both sides of the frame found at its middle is measured (inset and
  narrow) against the narrowest frame that holds it whole, or the page's text extent. *Why:*
  several displays of body size and one width make a frame of their own; a wider display row
  centred among them then failed the "narrow" test and was set as text. Before the limits were
  kept with their sums, such a display was drawn only because its limit rows were displays of
  their own that pulled the main row into the picture.

*Origin:* new. Nothing is dropped: the pieces only move to the line they belong to.

**W-140 A table takes in the rest of its rows.** *(New in WP-T, round 2; S16, after W-114's
caption and sub-figure steps.)* A table region (from a caption, its rules or W-139) that holds
pieces of at least `TABLE_MIN_CELL_ROWS` S3 rows takes in (1) the other pieces of those rows
whose middle lies within the table and its caption's extent and that are not prose in their
own column (a row of numbers S3 kept as one line, whose middle fell outside a box drawn round
the row labels only), and (2) the rows just above and below it, each within twice the table's
own row pitch (its median, at least LP) of the last, while every piece's middle lies within
that extent ± 2 B (a header wider than its column's cells) and none is prose or starts a
caption. A row of one piece is taken only when a row of two or more follows it, or when it lies
between the table and its own caption. It never grows past its own caption, nor across another
caption (the next table's).
*Origin:* new. *Why:* a table whose drawn box (a tint, a partial frame, a mid rule) covered only
some of its rows left the rest as paragraphs of numbers spliced into the text.

*(Changed in WP-T3.)* Under its own "Table N" caption, a region that holds a piece of one S3 row
(a header ruled above and below, its body rows unruled) grows too. A row whose cells (its pieces
split at gaps of `TAB_GAP_EM`) count at least three short ones (at most `TABLE_CELL_MAX_WORDS`
words) lined up within `TABLE_ALIGN_TOL` with a cell edge of the rows already taken, and at
least half of its cells so, is a table row even when one wide cell (a description) passes the
prose test. *Why:* such tables were read as body text, their cells run across the rows.

**W-1643 A numbered system in one marked-content sequence.** *(New in WP-EW, S16.)*
When several equations belong to one PDF marked-content sequence beside an
equation number, include every member in the display. An unclaimed interval
label might otherwise trim the crop through the rows. Require repeated equalities,
a single number beside the last row, and no crossing prose or other equations.
Leave untagged displays to the usual geometric tests.

*(Changed in WP-FG.)* Three or more closely spaced equalities in one
marked-content sequence can share a separately drawn brace. For a fraction
and numeric powers followed by a number alone at the right on the next
baseline, leave room for the brace on both ends. Require a complete linear
reading that fits the picture alternative, with no other text in the box.

*(Changed in WP-FW.)* Aligned terms in a system can look like table cells.
Before W-139 or W-240 reserves an uncaptioned region, leave it for the display
pass when all runs share one marked-content identifier and at least two lines
carry equalities beside the aligned upper and middle pieces of a left brace.

Within a single marked sequence, preserve the interval conditions of a
piecewise definition even without an equation number. Require an equality
ending in an opening brace with a column of interval tests on its right,
above and below its baseline, each aligned with a value in between.
A separately set indexed letter can also begin a derivation when a relation
follows on its baseline within 1.5 em and another row lies below. Without
a shared equation number, extend only one existing display missing that
operand. Keep the checks for prose, interfering lines and conflicting numbers.

**W-1644 Labelled fraction displays.** *(New in WP-EW, S16.)* A named
equation with a colon, an equality, a drawn fraction bar with stacked terms,
and a number aligned to another printed equation number can have the last
digit and its parentheses split across lines. Reunite the number, keep its
text and draw the expression together. For a single baseline of fractions
with unambiguous terms, linearize each term in its own horizontal interval
before writing the alternative. Do not infer a fraction from an underline,
a nested display or a table rule.

*(Changed in WP-FL.)* Measure superscripts and subscripts separately
within each numerator and denominator. Keep a numeric script even
when its value matches the printed equation number (W-124).
Keep the earlier linear reading for a large operator together with a
parenthesised script group where competing baselines make depth ambiguous.

**W-124 Float alt text.** *(New in X4 round; S16, refines W-114's alt text.)* A float picture's
alt is:
- with a caption: the caption, with a leading label rewritten "Kind N: rest" ("Fig 7. Bode…" →
  "Figure 7: Bode…", "TABLE IV: …" → "Table IV: …"); other captions as given;
- a display equation without one: "Equation (n): " (or "Equation: " with no number) and a
  cleaned linear form of the text inside the box: MathType's private signs read back (ð Þ ¼ þ À
  → ( ) = + −), the printed "(n)" and radical extender fragments ("sffiffiffi") removed, as are
  runs of two or more lone "<" / ">" (MathType's brace pieces), brackets with no partner
  dropped, punctuation at the ends and runs of spaces trimmed; no attempt at LaTeX; "Equation
  (n)" alone when nothing is left. An equation W-92 found no number for, whose text ends with
  one ("… (2)") or has one right after a "." or "," (read out of order), takes that number;
- otherwise empty.
At most 300 characters (cut with "…"). W-123 then maps the maths letters in it. *Why:* the raw
text (") dρ(u) = Z−1 exp λ u4dx dμ(u)") read as noise to a screen reader.

**W-126 Title and byline.** *(New in X4 round; after S16, before metadata.)* On the front-matter
pages, the first paragraph or heading whose normalized text is the title found by W-89 is the
title: a centred paragraph gets class `title` (1.2 em, bold, 0.8 em below). The next paragraph on
the same page gets class `byline` (1.5 em below) when it reads as a line of names: 2 to 30 words
once digits, daggers and commas are removed, at least 85 % starting with a capital or a linking
word ("and", "von", "de"), no sentence end and no label such as "Abstract". *Why:* set in the
same capitals, the title and the authors ran together as one block (a maths paper).

**W-128 Title block.** *(New in X4 round, fourth pass; refines W-126.)* The title may be up to
`MAX_TITLE_LINES` consecutive paragraphs on one page whose joined text is the title (a title
set over two lines came as two paragraphs); they become one `title` paragraph, whatever S9 made
of its alignment. The author block is the run of up to 8 paragraphs, stanzas or code lines
right after it on the same page, each at most 400 characters and none opening with a label
("Abstract", "Keywords"): the first reads as names (W-126), the next as names or as places and
mail (an "@", or a word such as University, Institute, Department, Laboratory, Research, Inc).
It becomes one `byline` paragraph whose printed lines are kept as line breaks: a paragraph is
cut where its source lines end (counting letters, spaces ignored), a stanza by its rows, a code
block by its lines. Affiliation marks drawn one by one ("D", ",", "@" as separate superscripts,
some in small capitals or italic) become one plain superscript ("D,@"). The block's alignment
comes from its printed lines, title included: centred when their middles agree (within half the
size, or 3 % of the widest line) and their starts do not; flush left (class `left`, against the
title page's centring) when their starts agree within half the size. *Why:* in a two-column
paper S9 measures alignment against the column, so a centred title came out right-aligned, the
mail address went into a block quote of its own, and an author list with marks was a stanza
with hanging indents. *Origin:* new.

*(Changed in fix round.)* When the title is not in the text flow (drawn as page furniture, a
banner over the first page), an author list that opens the first page and has an affiliation or
an address is still made one byline, one printed line per row. A conference paper set its two authors
side by side; one came out a stanza (lines kept) and the other one paragraph (name, university
and department run together).

**W-129 Licence box.** *(New in X4 round, fourth pass; after W-128.)* On the front-matter pages,
a paragraph or stanza of at most 900 characters with at least three of these cues is the
first page's licence and copyright box: © or "copyright"; "licensed", "Creative Commons" or
"permission to make"; ISBN or ISSN; a DOI; a venue (proceedings, conference, symposium,
workshop, or a year as ’25). It moves to just before the first heading after it that is not a
front-matter label (Abstract, Keywords, CCS Concepts, ACM Reference Format…), as a small
paragraph with its printed lines kept as line breaks; a gap break just before it goes with it.
*Why:* set at the foot of the first column, it sat between the CCS concepts and the keywords.
*Origin:* new.

**W-1560 Ruled right-to-left forms inside a page frame.** *(New in WP-EK, S16.)*
A frame around the sheet can turn all its text, even its headings, into
a single table picture. When that leaves no body text, look for complete
rows bounded by vertical rules of equal height and a horizontal rule at
both ends of each cell. Read every row right to left, retaining its bold
label and all lines in each value. Release the bold headings above the
grids as text. Keep each drawn choice mark beside its own label as a crop
of the original. A diagram could have similar ruling. Require a full grid,
text wholly within every cell and a right-hand bold label for every row.
Leave ambiguous choices and incomplete grids as pictures.

**W-1650 Table boundaries and headers.** *(New in WP-EX.)* A table border
drawn in pieces can end the preceding caption. In a ruled grid, preserve
sparse continuation text when the writing system has no case distinction
and the line shares the preceding entry's band. Preserve columns under
group headings and labels above units as header rows. A partial rule below
a lone group label separates it from the column labels. Mark native row
and column headers so readers can associate them with their values.

Require separate labels above a narrow gutter and at least TABLE_MIN_ROWS
paired entries on aligned baselines. A title, units or ornament alone is
insufficient. When that recovers a column, align a single header row with
body gaps only when all data cells keep their columns. In the new grid a
full row with a distinct integer key or aligned capital-letter key and a
second capitalized label can start an entry even if other cells start in
lowercase. Keep raised terms within their row and measurements with the
preceding key until the next complete keyed row. Keep sparse continuation
lines within the same ruled band in
Han and kana tables. Short distinct stubs with measurements in the remaining
columns become row headers. Preserve row and cell roles in the corresponding
row cards. Numeric data can resemble a row key, so exclude unheaded tables.

*(Changed in WP-FP.)* Keep a multiword heading together across the inferred midpoint
of a gap when every column has a separate label aligned to its left edge.
An explicit rule under a group still determines its span. A label above
the frame can span a group when each group has its own matching border
segment and repeats the same sequence of child headings. Keep both levels
in the table head.

*(Changed in WP-HU.)* A table whose wider gaps part only two columns is tested for hidden columns
too; it used to take three. *Why:* a header that wraps over the gaps ("Score 1: present but
unspecific") left "0.834 15.42 65.5" and its row's name in one cell. The proof asked for each new
column is the same.

**W-2100 Rows that a table's lines show beyond doubt.** *(New in WP-HU; S16 `clearRows`.)* In a
table with no rules between its rows, or in a band between two rules, one of three signs gives the
rows, and nothing else is then asked. (a) The leading: the steps between lines are of two kinds,
those inside a cell and, `LOOSE_STEP` larger or more, those between rows; each row's first line has
a label and most values, and under it each value goes on from one above. (b) Numbers that the
labels count up from the first line ("L0", "L1", "L2", "L3"). (c) Every labelled line fills every
column, and in half of some column's lines the next line's first word would have fitted on the line
above (the text had ended), or two columns in three hold one word a line (not
with a label in lower case among labels in capitals: a second line). In fewer than `FEW_LINES`
lines one that goes on from the line above leaves (c) open. A line without a label is a formula's
limits only within `LIMIT_REACH_EM` of a labelled one. *Why:* values in lower case under a label in
lower case were read as the row's next lines, so a table of word forms, of functions or of symbols
was one row. *Could go wrong:* (c) in a cell of short lines broken by hand in every column.

**W-2101 A line as far down as the rows are apart starts a row.** *(New in WP-HU; S16.)* `rowPitch`
is the least step between two neighbouring lines that both start a row. Where it is more than the
leading (`LOOSE_STEP`) or than `OPEN_STEP_EM`, a label that far under the one above, with nothing
between them, starts a row, whichever of its cells are empty; so does a line with a value where the
line above had none. A label in brackets does not. *Why:* a group's name with no values ("Sex", "ESR
(mm/h)") was joined to the row above or below it, whose figures then stood under both names.

**W-2102 A line under text that had ended starts a row.** *(New in WP-HU; S16.)* A line that fills
every column, none of whose cells goes on from above, and most of whose values stand under a line
with room for their first word, starts a row though it is in lower case. So does a label under an
empty cell when that is true of every value on its line; but not for the items of a list in a cell,
nor in a band whose first line has no label (its labels stand centred beside their values). *Why:*
the first line of a row was added to the row above. *Could go wrong:* a cell's text broken early by
hand, beside a label of two lines with a blank line between.

**W-2103 Two tables side by side.** *(New in WP-HU; S16 `sidePanels`.)* Two tables set side by side
in one frame share no row. Read as one, the right one's figures stood under the left one's labels,
and a narrow screen gave each figure the wrong name. A white gutter parts them when each side's
lines hold the same `PANEL_COLUMNS` pieces or more, no vertical rule stands anywhere else, and one
of two signs is there: the same line of headings, without a digit, over both sides, from each side's
first column on (and the normal grid found fewer columns than the two have, or the rows are out of
step); or rows out of step under at least `PANEL_LABELS` labels that both sides use, in as many
columns (one such label is enough when a rule is drawn down between the sides). Rows are out of step when `PANEL_OWN_ROWS` of each side's full lines stand beside no full
line. The left side's rows come first, then the right side's, as plain rows: their headings may
change on the way down, so none is made the label of every row. Letters set down the margin are
notes. Not for right-to-left lines. *Could go wrong:* a table that repeats all its headings, its
labels' too, for a second half of the same rows is read as two halves, one after the other, which is
still right.

**W-2104 A first row of values names no column.** *(New in WP-HU; S16 `rowOfValues`, `setApart`.)* A
table with no headings, or one that goes on from the page before, had its first row of data written
as the headings, and a narrow screen repeated those values as labels before every other row. The
first row is data when its figures are of the same kind as those under them (with decimals, per
cent, money, whole) and no word stands over a column of figures. Figures can name columns too:
years, a count, "(1)" "(2)", the steps of a scale. So the figures must also go up and down, or be of
several kinds, or one of them is too exact for a step (`MEASURED_DIGITS`), or the row's own label
is a figure like the labels below. A row told from the rest by its weight, its ground or a rule under
it alone stays the heading, and so do figures alone beside an empty corner. A first row that holds
only words is left as it was: nothing in it tells data from names.

**W-2105 A column's name that goes on in the second row.** *(New in WP-HU; S16 `gridOf`,
`goesOnBelow`.)* Headings on two lines with no rule between them were cut in two: "Number of" named
the column and "Pairs" stood under it as a value. A name cannot end in a small word ("of", "and",
"the"), in a cut word whose rest stands below in lower case, or in an open bracket that the line below
closes. When one in the first row does and has a line under it, the two rows are one, if the second is parted from the third
by a rule, by the end of the bold type, or by a step wider than the one between the two
(`LOOSE_STEP`). If nothing parts them, the first row is only the first line of cells that go on
further down, and names no column: the table is written as plain rows. Left alone: rows with a rule
between them, a name over several columns, a first row with an amount in it.

**W-2106 A row of values under the headings is no heading.** *(New in WP-HU; S16 `gridOf`, with the
signs of W-2104.)* Under headings that span columns, or when the first drawn rule stands under the
first row of data, that row was taken for a second row of headings, and every value further down
was labelled with it ("Rate 28.3: 61.7"). The last row of headings is data by the same signs as a
first row of values: figures of the kind under them, no word over figures, no years, count or steps,
and nothing that sets the row apart from the rest.

**W-2107 The end of a line set off by a wide space.** *(New in WP-HU; S16 `gridOf`.)* In a justified
cell a wide space can part the last word of a line from the text before it ("Berlin,   2000"), and
that word became a column of its own, read after the rest of its row. A column with no heading whose
only cell stands on the line of a text that ends in a comma, in the cell before it, belongs to that
text. Not in a table with vertical rules, one of fewer than four rows, or right-to-left lines.

**W-2108 One rule drawn down through a page's tables.** *(New in WP-HU; S16 `dividedTables`.)* A page
of tables in two columns, parted by one rule from top to bottom, was cut across that rule where the
white bands of both sides met. The next table of the left column then stood under the last heading
of the right one, and lines between the cuts were mixed text. When two table regions or more stand
beside the rule, at least one crosses it, none has a caption, no line crosses it, no other vertical
rule stands there, and next to none of the lines is running text (`DIVIDER_PROSE`), all that stands
beside the rule is one table. W-2103 reads its left side and then its right side. If only a grid
across both sides can be found, with headings, the table is drawn as a picture.

**W-2155 A table that goes on from the page before.** *(New in WP-HU; `s16-table-continued.ts`, after
every page's tables are found.)* A long table often doesn't print its headings again on the next page.
Its first row there was read as the headings, so a row of data stood over every figure below it. When
a page's first table has no caption and no text over it, the table before it was the last thing on
its page (footnotes aside), and each column stands where one did there (`COLUMN_SHARED`; facing pages
may have different margins), the table goes on. Its first row is then a row like the others, and the
table has no headings. It keeps them when a cell of them is a name in the headings before (they are
printed again), or when they are set apart as in W-2104: bolder, on a ground, or over a rule of their
own.

**W-2156 Figures right under a full row of names.** *(New in WP-HU; S16 `gridOf`.)* A rule drawn under
the first row of data, not under the headings, made that row a second one of headings ("Country
Tanzania" over the row for Nigeria). When every column has a name in the heading row above, and the
row under it is no bolder than the rest and holds figures of the same kind as those below, it is
data. Not when it only numbers the columns ("1", "2", "3"), or has a word over a column of figures.

**W-2158 A table cut below its headings.** *(New in WP-HU; `s16-table-continued.ts`, after W-2155.)*
When a table's region starts too low on its page, its headings and first rows stand outside it, and
the first row inside named every column ("990", "WIN 209"). When the line right over the table stands
as close as its rows do (`ROW_REACH`), and has words in three of its columns or more and none across
two, the table didn't start where it was cut, and it has no headings. A line of text, whose words
stand closer than cells do (`CELL_GAP`), is no such row, and figures over a row of words are the end
of another table.

**W-2159 Names under the first line of headings.** *(New in WP-HU; S16 `gridOf`.)* Where a rule or the
type showed only the first line of the headings, the line under it stayed a row of data: columns had
only their group's name ("Exports" over three years), or none. The rows between the headings and the
first row with figures are headings too when, over the columns of figures, they hold words in at
least two, and every such column has a name of its own. A row under a full row of names is one more
only when it names no row itself, alone fills the corner they leave empty, or is as bold as they
are, so a row of "n.a." or "ref." stays data. So does a row with values run into its names. And
when a row further down gives the columns other names (a second panel), these would stand over its
values, so the rows stay as they were.

**W-2157 A label wrapped over two lines.** *(New in WP-HU; S16 `wrappedLines`.)* A line with words in
the first column began a row, so a name on two lines ("de Ruiter et al," over "2017") was two rows
and the second had half of every cell under it. The lines beside the label tell. (a) It is set in
from the column's left edge (`HANG_EM`) and at least half of the cells beside it are set in by the
same step (`SAME_HANG_EM`) with their text going on: a hanging indent. The first lines of
paragraphs side by side are set in too, but under a whole sentence; a cell that begins a numbered
item is no such line. (b) The text of two cells beside it or more, and of most of them, goes on
from the line above: in lower case, its first word didn't fit up there. This shows nothing under a
cell in lower case too, where both labels are one word ("consistent?" under "equivalent?"). (c) So
does all the text beside it, and the label goes on in lower case under a capital. A rule between
the lines, a distance of `OPEN_STEP_EM`, or a value right under a value (rows of figures) keeps
them apart. Where as many labels are set in beside a cell that begins anew at its column's edge,
each column wraps by itself (lists of names side by side), and (a) tells nothing. A first row with
such a label that nothing sets apart (W-2104) is a row like the others, so it names no column: the
table has no headings. A row of names over rows that are mostly figures keeps them, though it is cut:
a cut label still tells the figures apart ("Last 3 months"). Where one row alone would be left, its lines stay rows, as one row is no
table. *Could go wrong:* rows of figures under an indented label ("Male"
under "Sex") have no text that is set in, so they stay rows.

**W-1763 What a header cell spans.** *(New in WP-GC; S16 `gridOf`, W-130.)* Five signs of a
header cell's reach. (a) A header row drawn with vertical borders: a label alone between two of
them spans the columns between them, however short it is; a border may stand up to a body size off
the line the columns are parted at, and a label cut into its words there is put together again.
A label alone over the cell's last column, nearer that column's middle than the cell's, stands over
that column alone: the border on its left was not drawn.
(b) When the first row's groups span columns and the same names stand under every group, those
names are a second header row. (c) A label alone over the header row, which already made two header
rows (W-130), spans every column, not the first one. (d) A label printed whole that runs past the
line between two columns, because the cells under it are short, spans only its own when the next
column has a label a column's gap away on its row. (e) A label set in pieces (letters, a small
figure, letters) is one label, up to a piece at another column's left edge; when every column has
such a label at its own left edge, each stands over its own column (W-1650). *Why:* "Training" over four columns was a cell
over one of them, and the models' names under it were read as data. *Could go wrong:* (b) needs
names with a letter in them, the same in the same order, so a first row of figures is never taken.
The columns a drawn cell covers still count as empty cells (`MAX_EMPTY`): bars drawn in the empty
cells under two groups of months are a chart, not a table.
A wrong label is worse than none, so these checks keep the older reading. The lower row is a header
only when each name stands over one column of values: in the groups no column has values and no
name, or a name and no values; no cell holds two pieces a column's gap apart; no name reaches over
a second column's values. And when the names below repeat in rounds ("F, M, Ratio, F, M, Ratio"), a
border that falls inside a round is the page's own slip, and (a) is not used on that row.
Nor does (a) take the first column's cell over a column of bare figures: that is a row's own name
run wide, as in a form.

**W-1779 The names under a group's label.** *(New in WP-GC; S16 `gridOf`, W-130.)* A label over
several columns names none of them. When the rows under it are bold down to the row where every
column of every group has a name, a different one each, and most of what stands under those names
is not bold, these rows (`HEAD_MAX_ROWS` at most) are header rows too, if each name stands over one
column of values (W-1763's check). *Why:* the years under
"Year" were read as data, and a narrow screen wrote "Year" before every count. *Could go wrong:* a
bold row of totals set straight under a group that names no columns would be taken for the names.

**W-1780 A two-column table's tinted header row.** *(New in WP-GC; S16 `textTints`, W-114.)* A band
of tint behind text is no picture's part, and it leaves the clusters with the rules around it. The
test spared a header row by its three pieces or more, so a two-column table lost its header row and
the frame of the next, and what was left was too short for a grid: a picture of its last rows, the
others loose, the row names in the middle of the sentences beside them. A band is a header row too
when a drawn column rule parts the words on it and carries on below it to a row rule.

**W-1781 A framed table with a photo in each row.** *(New in WP-GC; S16 `photoTable`, W-601.)* A
ruled grid with a picture in it was not read as a table: it became one picture, its words with it,
or a table whose photos were lost. It is a table of text when its frames say all: the four rules of
every cell are drawn, nothing else is painted there but the photos (PHOTO_MIN_EM × B or more each
way), no word crosses a rule or lies on a photo, no cell holds two columns, and the photos have
columns of their own (under an optional first row of names) with words beside each. Each photo is
drawn from the page into its cell, after the cell's words. Any other keeps to W-114.

**W-1830 A figure stacked on a table.** *(New in WP-GK; S16 `cutStackedFigure`, after W-114's
regions.)* A table and a figure under it (or over it) with no text between them were one region: the
table was written as cells and the figure was gone. They are two regions, each with its own caption,
when every level rule across the region (FULL_RULE_SHARE) and TABLE_MIN_CELL_ROWS rows of two pieces
or more lie on one side of the pictures, and a figure caption stands beside the pictures or was
given to the region. One rule is enough when the table has a caption. Lines of NOTE_WORDS words or
more straight after the last rule are the table's notes. *Could go wrong:* a table with no rules, or
a figure with no caption, stays joined; its pictures then go by W-1831. A grid with a table's title
just over it (`ownTitle`: "Table 3 Ratings by age", with no stop after the number) does not take the
caption of a figure above it, which drew the table as that figure. And a figure's label alone in its
paragraph takes the small type close under it as its caption (S16 images, `labelWords`).

**W-1831 Pictures in a table written as cells.** *(New in WP-GK; S16 `placePictures`.)* A table of
cells is not drawn, so a picture in its box was shown nowhere. Each is drawn from the page into its
cell, after the words: the column comes from the table's column edges (CELL_SHARE of the picture
lies in it), the row from the rules above and below or the words level with it. Pictures with no
words level with them make a row of their own; one that fits no column follows the table. A mark (a
tick set as an image, MARK_MIN_EM × B or more) is shown only in a cell that has nothing else, and never with words on it (some
pages draw each word again as a small image). A first row with a picture over the pictures of the rows below is no header. Left out: a page's
repeated images and background, stencils, strips, and a picture under the words of several cells,
which is their backdrop. What is left out is in the ledger as "in a table". The narrow copy keeps a
picture that stands in a header cell.

**W-1832 A picture with words on it is no table.** *(New in WP-GK; S16 `labelledPicture`.)* The
labels of a pie chart or an infographic line up in rows, and were written as cells without the
picture. A region with a content picture is a figure when its caption is a figure's and no rule
parts its rows (its own frame does not count), or when it has no caption and LABEL_SHARE of its
words lie on one picture that no rule crosses. A real table keeps its cells (W-1831).

**W-1764 A bold head over plain cells.** *(New in WP-GC; S16 `gridOf`, W-130.)* A second row that
opens in lower case is taken for the header's wrapped second line. Not when every cell of the
first row is filled and bold and nothing under it is, save the rows' own names in the first column:
the change of weight parts them ("ENGLISH" over "happy"). *Why:* each vocabulary table of a language course had its first entry joined to
its head. *Could go wrong:* a header whose first line is bold and whose second line is not is now
two rows; a third row or more in bold leaves W-130 as it was.

**W-1651 Repeated groups of measurements.** *(New in WP-EX.)* Three
matching segmented borders define column widths when the partial border
between the first two separates group names from repeated subheadings.
Use the number in the final column to locate each data row. Keep a
parenthesized continuation under the corresponding value and any notes
below the frame. When stubs and checkmarks are centred between paired
rows, repeat them for both rows. Preserve the algorithm and combination
as row headers, including in the narrow layout. Keep empty mark positions
so a blank under one variable never moves a mark into that column.

**W-130 Text tables.** *(New in X4 round, fourth pass; after W-114.)* A table float (W-114)
whose text is real PDF text is written as an HTML table, not its picture. Columns: interior
vertical rules covering at least 0.4 of the table's height; else white gaps of at least 0.8 of
the body line height that run down every row under the header. A header run of several words
across a boundary is cut into its words. Rows: with horizontal rules, each band between rules;
a band whose first column has several entries is split, one row per entry when they are set at
line spacing (booktabs), and only at a white stripe across every column when they are further
apart. An entry line that carries on the one above (its other columns' words start in lower
case, or it has none and starts in lower case or follows a hyphen) stays in its row. Without
rules, rows are baseline clusters, and a row with an empty first column carries on the one
above. Text above the top or under the bottom full-width rule (a DOI line, a source note) is
written under the table as `p.table-note`. Rows with no text are dropped. The first row is the
header (`thead`/`th`); a header word over several columns gets a `colspan`. Lines in a cell are
joined as prose, with a line break before a line that starts in capitals or a digit after one
not ending in "-". Keep the picture when there are fewer than 4 words, no column boundary, fewer
than 2 rows, a word below the header crossing a boundary, two full-size words stacked in one
cell, or more than half the cells empty. *Why:* a table drawn as one wide picture is
unreadable on a phone; real cells can be reflowed later (a "header: value" form) and searched.
*Origin:* new.

*(Changed in WP-FP.)* A single stub centred beside a multiline cell
within a ruled band holds the lines together when only one column wraps.
For body rows, require phrasing or list numbering in the wrapped cell and
keep separate measurements and parallel stacks eligible for row breaks. In an unruled table the
last numbered entry can have equally spaced lines above and below the
stub. Require two preceding numbered entries, a larger gap between
entries and complete lines in all other columns. Keep a sequence of
three or more numbered lines in a data cell as an ordered list when
the numbering begins at one and proceeds without gaps.

*(Changed in fix round.)* Rules covering half the table's width (the short rules under group
headings, together) cut rows too. A short rule just under a header word (booktabs' cmidrule)
gives the columns that word spans, and the word is not cut into words. The header is every
row above the first full-width rule under the top one (up to 3): a row of group headings ("IC
SWE", "SWE Manager", each `colspan` 4) and the column headings under it are both `thead`.

*(Changed in WP-E.)* A row also starts where the tops line up across the columns: a baseline
on which more than half of the columns start a cell (the column's first word there begins with
a capital or a digit, not a wrapped cell's lower-case run-on), with or without rules. A first
column that only groups rows ("Conventional imaging" over X-ray, ultrasound, CT and MRI) gave
one row per group. Rule pieces drawn end to end across the table (one under each column) are
not cmidrules: a header word over one is not spread over the next column. Where the grid still
cannot be read, the table stays a picture, drawn from the page turned upright (W-04).

*(Changed in WP-CK.)* A table with no rules between its rows reads statistics laid out as
estimates over their standard errors in brackets (W-1248), figures set as one text piece
(W-1249), row labels of two lines (W-1250), a head over pairs of columns above their own heads
(W-1251) and heads over an empty first column (W-1252).

*(Changed in WP-CO.)* Words a cell's text piece was split into at its spaces keep those spaces
when they stay in one cell (W-1255): a list of figures ("4, 5") no longer runs together.

**W-131 Hints for later passes.** *(New in fix round; S16 and the writer.)* A float's picture,
and a table read from text, carry hints for a pass that fits the book to a narrow screen:
- `data-kind`: `equation`, `table` (an HTML table of real cells), `table-image` (a table kept
  as a picture), `chart` (a figure with at least three lines of bare numbers: axis ticks) or
  `diagram` (any other line-art figure); a figure drawn from the PDF's own raster gets none (a
  photo and a scanned plot cannot be told apart). `photo` is reserved for a writer that knows.
- `data-text-pt`: the median size, in points at print size, of the letters and digits drawn in
  it (not scripts, not the equation number).
- `data-px-per-pt`: the picture's pixels per print point (its render scale after trimming).
- `data-breaks`: for a display equation, the x positions in image pixels where it may be split:
  each =, + or − on its widest line that stands between terms: not inside brackets, not under or
  over another of its lines (a fraction, a limit), not a sign right after another sign or an
  opening bracket ("= −1/N"), and not in the first or last tenth of the line.
- A layout table is marked `role="presentation"` (a converter that keeps one writes it; this
  converter writes only data tables, and html-to-epub unwraps layout tables, so neither writes
  it today); a data table is in a `figure data-kind="table"`.
*Why:* a narrow-screen pass guessed a picture's text size from its pixels; the converter knows
it. epub-narrow's "dense" mode now takes the size and scale from the hints, leaves a figure
marked `photo` upright. (Changed in fix round) No kind skips the letter count: a `chart` or
`diagram` with few labels stays upright, as only much small text gains from a turn.
*Origin:* new.

**W-1680 Numbered poster panels.** *(New in WP-FA.)*
On a single illustrated page, repeated sets
of at least three disjoint horizontal rules on four or more levels can define
parallel panels. Require sequential headings, a separate title and introduction,
a spanning footer, and a deep final row of plots in every panel. Read the
introduction by column and each panel to completion. Within a row, read each
label and its values down the stack before crossing a gutter.


**W-1681 Illustrated panel figures.** *(New in WP-FA.)*
Require a vertical axis and at least two
prose introductions followed by smaller numeric labels. Retain each plot through
its outer ticks, with its source labels as selectable caption text. Keep layered
photos together in the panel above or below the data. Use source lettering for
photo captions, including tilted lettering. Never promote tick labels to headings.


**W-1682 Illustrated summary and map.** *(New in WP-FA.)*
Require an illustrated backdrop, two
upper headings, a pair of prominent counts, a side column, a map with at least
three matching marks and nearby labels, and at least two comparison columns
with a shared heading line. Smaller text outside the map must have a note
marker. Read centered stacks downwards. Keep the map marks
and place names together and mask adjacent prose already given as text. Read
the small note after the comparison and the sidebar before the footer image.
For both poster forms, require every source line exactly once and every crop
available before replacing ordinary reflow.

**W-132 A picture is kept as the page shows it.** *(New in speed round; S16, after W-79.
"Blank" changed in the pale-picture round; cut back to four steps in its review: the text-free
drawing, the own-pixels drop, the empty-frame drop and "flipped never matches" were removed;
rule A (a one-colour fill) added and "flat" narrowed to bare paper in its second review.)*
A figure's picture taken from the PDF's own pixels is checked against the page as drawn, small
(long side `SHOWN_RENDER_PX`), text and all: what the reader sees.
0. *A fill is no picture* (rule A). Take the picture's own pixels left showing (cut by a
   rectangle clip; a JPEG decoded small, see below; over white where transparent), whatever the
   page draws: when at most `FILL_MAX_OFF` of them lie more than `BLANK_SPREAD` in any channel
   from their most common colour (colours counted at 64 levels a channel), it is one colour, a
   fill (a coloured panel, a black rounded box) behind text and drawings the page puts on it,
   when the page shows that colour there: the box's most common colour on the drawing lies
   within `BLANK_SPREAD` of it. Drop it; what the page draws on it comes out as usual (W-133
   applies only to what is kept). A one-colour picture the page shows otherwise (a logo given its
   shape by a mask, a picture the decoder could not read) is not a fill.
   A dark micrograph with a few small bright cells is not a fill.
1. *Orient.* The picture's pixels are turned to face the way the page draws them: mirrored,
   upside down or by quarter turns, as its placement matrix's axes say (a matrix at another
   angle, or sheared, cannot be turned to match: its picture is never "same").
2. *Same?* The turned picture and its box on the drawing are cut into the same grid of cells
   (up to `SHOWN_GRID` a side; transparent parts count as white paper), each cell holding its
   mean grey and its mean colourfulness (max − min channel). Each grid is stretched to its own
   contrast (darkest cell 0, lightest 1; a grid spanning less than `SHOWN_CELL_DIFF` is stretched
   only as far as that span would be), so a faint picture and the page's stronger drawing of it
   compare by shape. The outer ring of cells is left out. Only cells with content on either side
   count: farther than `SHOWN_CELL_DIFF` from the grid's paper (stretched alike), or colourfulness
   above `SHOWN_CHROMA_DIFF`. A cell matches when its grey lies within `SHOWN_CELL_DIFF`, and its
   colourfulness within `SHOWN_CHROMA_DIFF`, of the range the other grid spans in the 3 × 3 cells
   around it (the grids are cut from pixels that do not line up exactly). If at most
   `SHOWN_MAX_CELLS` of the content cells do not match, keep the picture's own pixels, turned
   (an untouched JPEG stays the original file; a JPEG the page turns is the drawing of its box at
   its own resolution, which is the picture turned).
3. *Not the same* (hidden by a soft mask, covered, drawn at an angle, a white layer under a logo):
   use the page's drawing of the box (clipped, W-133), at the picture's own resolution (W-133),
   text and all: words over a picture appear in the crop and also come out as text.
4. *Drop* the picture only when that box on the drawing is *bare paper* (rule B): flat, nearly
   one colour, and that colour the page's own just around it. Take the box's most common colour
   (the outer ring of pixels left out); the box is flat when at most `BLANK_MAX_MARKED` of its
   pixels are more than `BLANK_SPREAD` from it in any channel. The page's colour is the most
   common one in a band `BLANK_RING` pixels wide just outside the box (white when the box fills
   the page); the two must lie within `BLANK_SPREAD` in every channel. A pale picture with
   visible shapes (a watercolour, a pastel map, a light-grey diagram) is not flat, however
   light; a flat dark or coloured box on white paper is not bare paper. Bare paper drops the
   picture whatever its own pixels hold.
Without a renderer the picture is kept as extracted. A picture the extractor hands over already
encoded (JPEG) is decoded small (about twice its box's size on the check drawing, at least
4 × `SHOWN_GRID` a side) for the check only. Encoded PNGs are not checked.
*Why:* a PDF can draw an image so that it does not show (a frame under a soft mask in a web
page print; a picture painted over), and its raw pixels then put a black frame or a blank box
into the book. "Blank" was once "no pixel darker than 0.8 grey", which dropped genuine pale
pictures. A false "differs" costs only the render in place of the pixels; a false "same" ships
junk, so the test leans to "differs". A duplicated label in a crop is accepted over a chart that
loses its labels. *Origin:* new.

**W-133 A clipped picture is the part the clip shows.** *(New in pale-picture round; extractor
and S16.)* The extractor follows the clip through the drawing like the transform: a path
followed by a clip (W or W*) narrows the clip to the path's bounding box; a form XObject's
bounding box narrows it inside the form; saving and restoring the graphics state (and a form's
begin and end) push and pop it. The clip is exactly its box when the path is one axis-aligned
rectangle (on the page), otherwise only bounded by it. An image's box is its placement box cut
to the clip box. When the clip trims it:
- a rectangle clip, image placed square-on (no rotation or shear, not mirrored): its own pixels
  are cut to the part left showing (the clip box mapped back through the placement matrix) and
  its pixel size shrinks with them; an image handed over already encoded is rendered instead;
- otherwise (a shape such as a circle, an image not drawn upright): the page's drawing of the
  clipped box is used, after the W-132 flat-box test.
A shape clip that encloses the whole image (rounded corners) changes nothing. Every crop W-132
or W-133 draws in place of the pixels is drawn at the image's own resolution: its pixel width
over the width of the box it was placed at (long side over long side when drawn turned), no
more than a float (W-114) may be drawn at: `FLOAT_MAX_RENDER_PX` on the long side, and at most
`FLOAT_RENDER_SCALE` or, if larger, the zoom of `FLOAT_ZOOM_PX` across and `FLOAT_ZOOM_MAX_AREA`
px². Only the box is drawn, never the whole page at that scale. *(Crop scale new in the
crop-resolution round; was the image's long side, capped at `COVER_RENDER_PX`, over the box's.)*
*Why:* design tools place a photo larger than its frame and clip it; without the clip the book
shows the parts the layout cut off, or a render of the full box pulls in neighbouring text.
*Origin:* new.
*(Changed in WP-D.)* Text is hidden by the clip only when its glyphs miss the clip: the run's
start lies left or right of it, or its em box, from the baseline up to the font size, lies
wholly above or below it. Before, only the start point on the baseline was tested. A browser's
print clips each line to its line box, which for Thai (tall marks above and below) ends a few
points above the baseline: the baseline lay outside the clip, the glyphs inside, and visible
body text was dropped.

**W-134 A crop that is the page's text is no picture.** *(New in WP-F round; S16, in W-132
step 3.)* A picture W-132 would draw as a crop ("not the same") is measured on the same check
drawing: take the box (the outer `BLANK_RING` pixels left out) and its most common colour, the
paper; ink is every pixel more than `BLANK_SPREAD` from it in any channel. The page's text lines
more than half inside the box are masked, each line's box widened by one pixel. When at most
`CROP_INK_BESIDE_TEXT` of the ink lies outside those masks, the crop is that text (a boxed
"Upcoming meetings" panel, a "How to Cite This Article" banner, a flowchart's text boxes): drop
the picture; the text comes out as text. A box with no text lines inside, or no ink, is not
measured. Maps, photos and charts with labels have most of their ink beside the labels (0.6 to
0.99 on the dev crops) and are kept.
*Why:* 52 of 138 crops on the dev set held extracted text, and the reader saw it twice, once
blurred. *Origin:* new.

**W-133b Text the clip hides is dropped too.** *(New in WP-G; extractor; companion to W-133.)* The extractor follows
the text matrix through the drawing (BT, Tm, Td, TD, TL, T*, ', ") and records where each
string is drawn and under which clip. Text drawn wholly outside its clip box is not on the
page and is dropped. Matching is by the string's start point; a string pdf.js split in two is
judged by the nearest drawn origin on its baseline to its left. Pages with no clipped-out text
are untouched. *Why:* a figure pasted from another PDF (a journal's own manuscript page cut down
to its figure) carries that page's whole text layer under the clip; it was read as body text,
interleaved with the article ("FOR PEER REVIEW", the manuscript's lines) and the book gave up
on join health (W-84).

**W-2060 A line that starts just outside its clip is still on the page.** *(New in WP-HN; extractor
`dropClippedText`, `runsIntoClip`; changes W-133b.)* W-133b judged a piece of text by its start alone:
starting more than a point left of the clip, it was dropped with all its words. A level piece that
starts left of the clip by no more than its own size, and has at least `SHOWN_LINE_SHARE` of its
width inside it, now stays, whole. *Why:* a browser prints a long list's numbers, or bullets that hang in the margin, a point or
two past the edge of what it clips to; the first line of each entry was lost, and the entry began in
the middle of a sentence. *Could go wrong:* a pasted page cut down to one part shows the ends of
lines that begin outside it, and a narrow table cell the ends of its text; those begin further
out, or show less than half of their width, and stay out.

**W-2127 The text layer of a scan says nothing of the print's type.** *(New in WP-HX; extractor
`underScan`, `src/extract/scan-layer.ts` `evenScanLayer`; W-59 `fontStyle`.)* Some archives paint a
page's recognised text first and the scan over it, as a picture or a pattern that fills the page. All
text of a font painted before such a picture (opaque, over `COVER_PAGE_SHARE` of the page) is
`unseen`: its font never counts as monospaced, so the page is no program listing. Where the layer
gives neighbouring words sizes of their own (`UNEVEN_SHARE`), taken from the height of their letters,
each line gets one baseline and one size, the page's if it is within `PAGE_SIZE_TOL` of it, and its
words become one piece of text while the gaps between them are word spaces (`WORD_SPACE_EM`): a
heading across two columns is not cut where a word space falls on the gutter. The
report counts such pages (`rules["W-2127"]`) and warns that the layer may miss parts of the print
(`scan-layer`). *Why:* pages of old journals, recognised into Courier, were one block of code with
the line ends of the printed column, and words stayed divided. *Could go wrong:* an unseen layer of a real listing loses its rows; a
heading of a scan that is less than `PAGE_SIZE_TOL` larger than the text is a plain line. Where a
warped page all but closes its gutter, lines of the two columns that share a height are read as one.

**W-2147 A line past the clip that the next page prints is read there only.** *(New in WP-HZ;
extractor, `src/extract/clip-edge.ts`; companion to W-133b.)* W-133b keeps text whose em box reaches
more than a point into its clip. A level piece of text of which only the empty top of that box
does (the clip's lower edge lies `LETTER_TOP_EM` of its size or more above its baseline) shows no
letter. Such a line is left out, and named in the ledger as `clipped`, when the next page has the
same whole line and shows it. Without that line on the next page it stays, though print doesn't
show it. *Origin:* new. *Why:* a browser cuts its pages out of one long one, so the first line of a
page is also in the text of the page before, just past the cut: the reader met it twice, in the
middle of a sentence, with the page's foot beside it. *Could go wrong:* a line whose accents or
tall marks reach over the edge is left out there too; it stands whole on the next page.

**W-2062 Text under a page begun anew is left out.** *(New in WP-HN; extractor `dropCoveredText`,
`src/extract/covered.ts`.)* A level piece of text is left out, and named in the ledger as
`painted-over`, when an opaque rectangle over at least `COVER_PAGE_SHARE` of the page is painted
after it and covers it whole. The rectangle must be plain: no pattern, transparency, blend mode or
soft mask, in no layer that may be switched off, and not cut to another shape. Text stays when it
is an OCR layer (never painted), when it is drawn again after the rectangle (another text starting at
the same place, a new running head over the old one, is not the same text), when a picture lies on
it later, and when shapes no taller than `LETTER_SHAPE_EM` over `LETTER_SHAPE_SHARE` of its width
are painted on it later: they may be its own letters. All of a page's covered text stays when it
holds a whole sentence (`holdsSentence`, W-2061): artwork laid over a chapter's opening hid the
passage from print, but not from the reader who wants it. *Why:* designers paint over an old page and
leave its text in the file; the old title stood in pieces inside the sentences of the new page.
*Could go wrong:* text under a smaller shape is still written, also when print hides it: a web
page's fixed bar covers lines of the article, and those are wanted.

**W-280 A transparency group's box clips it.** *(New in WP-K3; extractor; extends W-133 and
W-133b.)* A form XObject that is a transparency group comes from pdf.js as `beginGroup`, which
carries the form's bounding box (and matrix), followed by a `paintFormXObjectBegin` with no box.
The box was read only from the latter, so a group form was never clipped. Now `beginGroup`
clips to its box under the current transform (and the group's matrix), as the page renderer
does, and `endGroup` restores the clip. Text and images inside the group are tested against
it as against any clip. *Why:* a figure pasted from another PDF (a manuscript page or a whole
poster cut down to one panel) is often a transparency group; its hidden text (node labels and
code from a zoomed-out graph, a pasted page's caption and body) was read and set beside the
article's own text, though a render shows none of it.

**W-680 A painted path is boxed by what the clip leaves of it.** *(New in WP-AH; extractor
`readPaths`; changes W-114's path boxes, extends W-133 and W-280 to paths.)* The path reader
follows the clip as the image reader does: `W`/`W*` and the path after it, a form XObject's
bounding box, a transparency group's box, and save/restore. Each painted path's box is cut to
the clip in force when it is painted (the clip a `W` sets holds from that path's paint on); a
path the clip hides whole is not a painted path. The page's own edge is not taken as a clip:
W-114 tells page design (a cover's artwork, a band) by its bleeding off the page, and cutting
such paths to the page made a cover's title a whole-page picture. *Origin:*
new. *Why:* plotting programs clip a chart's bars and lines to its axes and often draw them
far past (a bar to the axis's "infinite" base, a line on a log scale). The path boxes ran
thousands of points off the page, W-114's region grew over them (a figure 8,000 pt tall,
or reaching 5,000 pt above the page), and the crop drawn from that box, cut to the render's
size cap, came out as a flat white strip (54 × 2400 px) in place of the chart.

*(Changed in WP-AH.)* A clip edge on the page's edge, or past it (within `PAGE_EDGE_TOL`), does
not cut a path: the other edges of that clip still do. *Why:* many producers clip the whole page
(or a form) to the page box. That clip cut a magazine page's bleeding artwork to the page, W-114
no longer saw it bleed, and it took the artwork and the article on it as one whole-page picture.
A path drawn over the whole page (its own box on or past all four page edges) keeps that box
under any clip that shows part of it: it is the page's frame or backdrop, which W-114 leaves out,
and a spread clipping each half to itself cut it to a half-page box that W-114 took as a figure's
frame, so the half's diagrams were no longer figures and their labels widened the body's measure.

**W-681 A figure does not take in a filled panel of the page's text.** *(New in WP-AH; S16,
W-114 step 2 and its label growth.)* A text panel is a fill at least 12 B wide, on the page,
with no picture on or touching it, holding either three or more lines of words at
`TEXT_PANEL_MIN_SIZE` × B or more with `FLOAT_PROSE_MIN_WORDS` words or more among them (running
text, or a list of names and roles), or a row of three or more such pieces on one baseline (a
table of text). Nothing else lies on it but thin pieces (under `FLOAT_TINT_THIN_EM` × B: borders,
cell rules) and fills that hold its own lines or run across it as bars no taller than 1.5 LP
(label bars). When a cluster of paths and pictures holds such panels and still has a figure
without them (an image, or `FLOAT_MIN_PATHS` paths), the panels and their pieces leave it and
are never made a picture; and a figure's label growth does not take in a panel's lines it does
not already cover. A figure may still take labels in small type (a map key, a legend under
`TEXT_PANEL_MIN_SIZE` × B), and a panel the figure's own marks lie under stays inside its box.
A plot's backdrop holds its marks and a legend its swatches, so neither is a panel. *Origin:*
new. *Why:* once W-680 gave a clipped map its real size, W-114 grew the map's figure over the
dark panel of partners and roles beside it and the table of year, level and place under it
(9–9.5 pt on an 11 pt body); the reader had that text only as pixels.

**W-820 An image repeated through the book is never part of a figure.** *(New in WP-AO; S16,
W-114 step 2; uses W-21.)* An image S5 found repeated at one place on many pages (W-21: a
running band, a header strip, a logo) is the page's furniture: W-114 leaves it out of its
clusters, so it is never a figure and never takes a figure's caption. `detectFloats` gets
S5's repeated images per page. *Origin:* W-21. *Why:* W-114 gives a caption to the first
cluster that wants it, and a report's coloured header band (repeated on every page) came before
the chart under the caption; the band became "Figure 2" and the chart itself was left an
uncaptioned picture or none at all, so the reader saw a strip of the page header for the chart.

**W-821 A figure the page's text cuts down to a strip is not made.** *(New in WP-AO; S16,
after `cropBox`.)* When the crop left of a figure, once the page's text has cut it, is under a
figure's least size (`FLOAT_MIN_WIDTH_EM` × B wide or `FLOAT_MIN_HEIGHT_EM` × B tall, the sizes
a cluster needs to be a figure at all), the figure lies behind that text (a photo or tint the
column is set over). It is not made: its lines go back to what they were, and a caption it
took is text again. *Origin:* W-114. *Why:* a photo down the side of a page, joined with a
page-wide band and the bullets of the column beside it into one region, was cut by the column's
lines to a 494 × 5 pt strip of backdrop. The picture showed nothing, and the words the region
had taken ("mechanisms,", "and", a numbered note's "1.") were lost from the text.

**W-822 Running text in a figure's area stays text.** *(New in WP-AO; S16, W-114 step 3,
`sideText`; changes `cropBox`.)* Among the lines inside a figure's area, a block of
`SIDE_TEXT_MIN_LINES` or more lines in one size, most flush at one left edge (the others
paragraphs' first lines, indented up to 2 em), under `SIDE_TEXT_PITCH` × their size apart and
with no other line between them in their column, is running text when every line but its first
and last (a label, a paragraph's short end) holds `SIDE_TEXT_LINE_WORDS` words of letters or
more unless the next line is indented, the block holds 2 × `FLOAT_PROSE_MIN_WORDS`
words, and nothing is drawn under it: no path or image crosses the block except one that holds
the whole block or the whole figure (the panel or tint both sit on), and no other of the
figure's lines lies over it (a display title or a big quote mark: the mask could not white the
text out under those glyphs), and most of its lines are not in a monospaced face (a code listing
in a panel stays the figure's). Only lines no earlier stage marked count (a line S5 held as
furniture would be dropped, not read, once out of the figure). Such lines are not the
figure's: they stay text, the crop does not cut at them, and the picture masks them out (W-92's
mask). When every line of the figure is such text and all its drawing lies under the text or
has no area (hairline rules: a frame round a quotation, a highlight), no figure is made. *Origin:* W-114, W-681. *Why:* a magazine sets a diagram's explanation as a small-type
column inside the diagram's area, and a chart's caption in its top corner; W-114 took the whole
area as the figure, and the reader had those paragraphs only as pixels (W-681 frees such text
only on a filled panel).

**W-823 Text on a repeated band is a running head.** *(New in WP-AO; S5, after W-21.)* A
line lying inside an image W-21 holds as repeated (within `REPEAT_IMAGE_POS_TOL`), where the
image is under half the page's height (a band, not a page's background), is a running head when
the same words (W-19's key, with letters) lie on such a band on another page too. It is
dropped and ledgered like any running head, so it is no heading and no contents entry. A band
title printed once stays the page's text. *Origin:* W-19, W-21. *Why:* a report prints its
section's name on a coloured band across the top of the section's pages; the band image went
as furniture, but its text, wrapped over two lines, was no running head to W-19 (a head is one
line, and a wrapped title's first line is a heading's), so the first line came out as a heading
on every band page, with a contents entry each, while the second was dropped.

*(Changed in WP-AS, W-900.)* Only a heading's length of text on one band counts.

**W-860 A shading paints its clip.** *(New in WP-AQ; extractor, `readPaths`.)* A shading
operator (`sh`) is a painted box: the clip in force, cut to the page. With no clip it paints the
page, which is no drawing of its own, and makes nothing. A pattern colour (`scn` with a pattern:
a gradient, a tiling) is a paint, never taken for white. *Origin:* W-680. *Why:* a report drew a
chart's bars as a clip of the bar shapes filled by one gradient; `readPaths` saw only the grid
lines, so the chart was never a figure and its labels came out as loose numbers and words.

**W-861 Caption words of other languages.** *(New in WP-AQ; S16, W-114.)* `CAPTION_START` and
the caption label know "Figura", "Figur", "Abbildung", "Abb.", "Graphique", "Gráfico", "Gráfica",
"Grafik", "Schaubild", "Diagramm", "Tabla", "Tabela", "Tabelle", "Tableau", "Tabella", "Cuadro",
"Quadro", "Ilustración", "Ilustração", "Illustration", "Mapa", "Karte" and "Carte" as they know
"Figure"; "Tab…", "Cuadro" and "Quadro" are tables. *Origin:* W-114, W-704 (the outline already
knew these words). *Why:* "Figura 2." over a chart in a Spanish report stayed a loose paragraph
and the chart had no caption.

**W-862 Header and footer rules are no part of a figure.** *(New in WP-AQ; S16, before W-114.)*
A thin level rule (1.5 pt or less, a third of the page wide or more) in the page's outer tenth,
at the same left and right margins and the same distance from its edge (within
`REPEAT_IMAGE_POS_TOL`) on `REPEAT_RULE_MIN_PAGES` pages or more (portrait and landscape pages
alike), is a header or footer rule: no figure takes it, and the lines between it and the page's
edge (a running foot S5 did not know) are no figure's labels. *Origin:* W-17, W-820. *Why:* a
landscape diagram took the footer rule and the section name under it into its picture, so the
crop ran to the page's foot.

**W-863 A wider rule apart from a figure's edge is the page's.** *(New in WP-AQ; S16, W-114
step 2.)* A rule that is a figure cluster's topmost or bottommost piece, `FLOAT_EDGE_RULE_APART_LP`
line pitches or more from the rest, and a body size or more wider than the rest on a side, leaves
the cluster. *Why:* the rule a report sets over a chart's source and notes joined the chart, and
the crop took the notes and the page number with it.

**W-864 A chart's grid is one piece.** *(New in WP-AQ; S16, W-114 step 2.)* Level rules of one
left edge and width (within `REPEAT_IMAGE_POS_TOL`), `FLOAT_GRID_MIN_LINES` or more, evenly
spaced (largest gap at most `FLOAT_GRID_EVEN_RATIO` × the smallest), join the cluster that holds
any of them together with a piece that is not a grid line. *Why:* the outer grid lines of a line
chart lay further from the plotted line than the cluster gap; the crop stopped short and the top
and bottom tick labels came out as loose numbers.

*(Changed in WP-AQ, later.)* That other piece is a mark: an image, or a path that is no thin level
rule (taller than the tint limit or than it is wide: a bar, a plotted line, an axis). Level rules
alone are no chart. *Why:* a manual's contents page underlined each linked entry word by word; the
first words' strokes, one extent on every row, made a "grid", another row's strokes counted as its
mark, and three rows of the contents came out as a blank picture.
*(Changed in WP-AQ, later still.)* No caption's line lies between the grid's first and last rule.
*Why:* a bulletin stacked three charts in a column, each under its caption and a column-wide
title rule; the three title rules, one extent and evenly spaced, made a "grid" that joined the
three charts into one figure whose crop kept only the middle one, so the other two charts' labels
were lost.

**W-865 A source line stays text.** *(New in WP-AQ; S16, `growOverLabels`.)* A line starting
"Source:", "Note:", "Fuente:", "Nota:", "Fonte:", "Quelle:", "Anmerkung:", "Remarque:" (and
plurals) outside a figure is never grown into its picture; a drawn table still takes its notes
(WP-E). *Why:* a figure's source line went into its picture as pixels, while the next figure's
stayed text; the words were lost to search, reflow and the content check.

**W-866 A title's last line is no label.** *(New in WP-AQ; S16, `growOverLabels`.)* A short
line is not grown into a figure when a line of its size, boldness and column just above it
(within 1.6 × its size), outside the figure, is no label itself (body size or more, over four
words, over a third of the figure's width): it carries that line on. *Why:* a chart title over
two lines kept its first line as text and its second ("Index, 2010-2025") as pixels.
*(Changed in WP-AV.)* A line above of numbers alone (an axis's ticks) holds nothing back (W-942).

**W-867 A chart's value axis.** *(New in WP-AQ; S16, `growOverLabels`.)* A column of
`FLOAT_GRID_MIN_LINES` or more tick labels (a number alone, one size, one aligned edge, evenly
spaced by W-864's ratio and at least 0.8 × their size apart) beside a figure, within
`FLOAT_AXIS_REACH_EM` × B, and level with it, is the figure's: its box takes the whole column,
unless a line of prose would come inside. *Why:* the value labels of bar and line charts sat
further from the plot than a label's side reach and were written after the picture as a column
of loose numbers.

**W-1854 A narrow piece belongs to its rule.** *(New in WP-GM, taken out after a check over whole
books.)* It joined a table's rule across pieces under 3 B wide where they touch. The joined rules ran
across two tables set one over the other and made one of them, some tables of cells became a
picture, and a rule stopping short at each column left the table in loose lines. A new try should
keep what the page gives without it wherever the joined rules do not end in a table of cells.

**W-868 A diagram of labelled shapes is no sidebar.** *(New in WP-AQ; S16, W-114 step 2,
changes the uncaptioned-words test.)* An uncaptioned cluster with over 60 words inside, over four
per piece, is read as a sidebar or boxed note only when at least one of its lines runs across
it, in any size (0.6 of its width, FLOAT_PROSE_MIN_WORDS words, not cut into cells: the
`proseLines` measure without its body-size test, so a boxed notice in small type stays text).
With none, its words are the labels on its
shapes, and it is a figure, unless it holds a picture: a photo with narrow columns of small type
on one panel is a story spread, whose words are text. *Why:* a report's value-chain diagram (nine
filled shapes, each labelled, a short centred note in one) had 65 words of labels and was dropped
whole: the reader got its labels as loose bold lines and no picture. Without the picture's
exception, a magazine-style spread (photos over three narrow columns) became one picture of the
page.
*(Changed in WP-AV.)* Fills that tile a grid of cells count as a line across it (W-941).

**W-869 A fill across the page's width is a backdrop band.** *(New in WP-AQ; S16, W-114
step 2.)* A filled path over 98% of the page's width (and thicker than a rule) is no figure's
piece when it is a tinted band the page's text and a chart sit on: such bands that touch one
another make one section, and the section is a backdrop when a line of the body's size (a
caption, a title, a paragraph) has its centre on one of them. The chart is judged without it
(W-114 already left out a fill over the whole page). A section with only a chart's small type on
it stays a piece: it is the chart's own panel and holds the chart's pieces together. *Why:* a
report set each figure on a page-wide pale band with its title and notes; the band joined the
bars, the cluster took the band's paragraphs, and was read as a boxed note, so the bars were lost
and their labels came out as loose text. Without the band, a full-page panel of small multiples
(three country charts on one band) fell apart into bare bar strips with their labels loose.

**W-872 A plain ruled table is a table whatever its caption calls it.** *(New in WP-AQ; S16,
W-114 step 1 and the leftover-caption step.)* Level rules over rows of text cells (W-114's
`tableLike`), with no drawn data line among them and no fill but bands across the rules (a shaded
row, or its cells' fills side by side, together at least 0.9 of the rules' width), are a table:
a figure caption on them keeps its words but not its kind, and an uncaptioned one is no longer
turned into a figure by reaching a figure caption past its labels. A grid with a bar or a legend
key among its rules is still a chart's. *Why:* a report numbered its tables among its figures;
once W-861 knew that language's caption word, a five-row table took the figure caption and was
drawn as a picture, its numbers only pixels.

**W-873 The sides of a border round every page are no part of a figure.** *(New in WP-AQ; S16,
W-862 turned a quarter.)* A thin upright rule (1.5 pt or less, a third of the page tall or more)
in the page's outer tenth of its width, at the same top and bottom margins and the same distance
from its side (within `REPEAT_IMAGE_POS_TOL`) on `REPEAT_RULE_MIN_PAGES` pages or more, is a
side of a page border: like W-862's header and footer rules, no figure takes it. Only W-862's
level rules cut off the lines between them and the page's edge. *Origin:* W-862. *Why:* a book
drew a frame round each page; W-862 took the frame's top and bottom as header and footer rules,
and the left side then joined the underlines of the section heads into a page-tall "figure" whose
mask left bits of the prose under it as pixels (bleed).

**W-874 Shadings on a full-page photo are the photo's.** *(New in WP-AQ; S16, W-114 step 2;
W-860's boxes carry `shading`.)* On a page with an image over 0.9 of its area (the backdrop W-114
already leaves out of every cluster), a box painted by a shading (W-860) is a light effect on that
photo (a glow, a haze, a soft shadow) and no figure's piece. *Origin:* W-860. *Why:* once W-860
saw shadings, a magazine's soft glows over its opening photos made clusters of four or more
pieces; the "figure" was cut at the title, and the crop sliced the title's big letters.

**W-875 A caption between two rules splits their stack.** *(New in WP-AQ; S16, W-114 step 1.)*
A rule stack (level rules of one extent) is cut, as prose and a head cut it (W-114, W-444), where
the first line of a caption lies between two of its rules: the rules on each side are two
floats'. *Origin:* W-114, W-861. *Why:* a bulletin stacked three charts in a column, each with a
column-wide rule under its title; once W-861 knew the language's caption word, the three rules
made one stack that took the middle chart's caption, joined all three charts into one figure,
and the crop kept only the middle one, so the others' labels were lost. A report's two tables
under their captions merged the same way and took the sentence between them.
*(Changed in WP-AQ, later.)* The caption cuts only when something is drawn under the rule below
it: a path that starts within CAPTION_MAX_GAP_LP line pitches of the rule, over the rule's
extent widened by the stack's 3 pt tolerance (a boxed table's side edges stand just off its
rule's ends). A rule with nothing drawn under it closes a ruled float's frame (table, caption,
closing rule), and the caption stays that float's. *Why:* a journal's ruled tables put the
caption between the last row and a closing rule; the cut left the frame's top rules with the
caption and the body rows fell out as an equation picture or loose text.

**W-1761 Rules that each close a figure are no frame.** *(New in WP-GC; S16, W-114 step 1.)* A
journal sets its figures one above the other, each as a picture, its caption under it and a rule
of the column's width after that. The rules have one extent, so they made one stack: its box held
the second and third pictures, took the second caption, and the crop kept one picture; the other
picture was lost and its caption became a paragraph. A stack of three rules or more is now cut at
each rule that closes a figure, when two or more do: between it and the rule before stand
one figure caption, ending within `CAPTION_MAX_GAP_LP` of the rule, and a picture or drawing at
least `FIGURE_MIN_EM` body sizes tall, all of it over the caption. Each picture then finds its own
caption. *Could go wrong:* one frame of three rules holding two captioned pictures is now two
figures, which is how it reads. One such gap changes nothing: a ruled frame can hold a figure.

**W-1762 A table larger than the body has no heads in it.** *(New in WP-GC; S16, W-444.)* W-444
cuts a stack of rules at a line in heading type that stands alone at the rules' left edge. A
grammar sets its tables in type larger than its notes, so the second line of a wrapped first cell
("third" over "person") was such a line, and one table became two with the row between them loose.
A line set in the size of most of the lines between the two rules, three of them or more, is now
a cell. Not over a rule that underlines words: one within `UNDERLINE_EM` under a line's baseline,
inside the line, that ends where the line ends. Long addresses in a bibliography are broken over
lines and underlined, and their underlines are no table's rules. *Could go wrong:* a real head between two tables whose loose lines are as
large as it: they stay one stack, as two tables ruled alike did before W-444.

**W-1765 A caption in its table's own band.** *(New in WP-GC; S16 `bandCaption`, `ruleStacks`,
`gridOf`.)* A journal prints "Table 7 Test results …" inside a filled band on top of the table.
The line has no mark after its number, so W-114 did not know it for a caption, and it became the
table's first cell or loose text. It is the caption when it opens in bold with a caption word, its
number and a title, `BAND_CAPTION_MIN_WORDS` words or more, as the first line of a filled band
that holds only it and the lines wrapped under it at the same start, and is no taller than those
lines and `BAND_PAD_LINES` of padding. Fills of one extent that touch are one band. The band opens
a table: a rule on its top edge ends the table over it, the caption goes to no box above it, and
W-875 does not cut at it. In the grid the band's foot closes the frame as a rule does, so the
header row under it stays the header. *Why:* a run of such tables down a page took each other's
captions. *Could go wrong:* a table whose first band is one bold cell opening "Table 2 …" with no
other cell beside it: that is a caption in all but place.

**W-870 A masked box is painted in the colour around it.** *(New in WP-AQ; S16, changes
W-92's mask painting.)* Text taken out of a figure's picture (W-92, W-822) was painted white.
Each masked box is now painted in the commonest colour on a ring two pixels outside it, read
before any box is painted; kept boxes stay as drawn. *Why:* a diagram's tinted note panels,
whose bullet lines came out as text, showed white bars where the lines had been.

**W-871 A notes block at a figure's foot stays text.** *(New in WP-AQ; S16, beside W-300.)*
Inside a figure, the first line that starts like a notes or source line (W-865's words:
"Notes:", "Source:", "Fuente:", …) and the lines below it are text when no path or image crosses
them (a frame or tint that holds them whole does not count), they are no larger than that first
line, and they start over 2 em below the figure's top. The picture ends above them. *Why:* a
paper framed each pair of charts with their notes; the notes were only pixels in the picture.

**W-940 A small caption on the body's line grid.** *(New in WP-AV; S16, `findCaptions`.)* A
caption runs on to its next line when the step between their baselines is within 1.6 × the
larger size (as before) or, for a caption in type at most `CAPTION_GRID_SMALL` × the body size,
within `CAPTION_GRID_SLACK` × the body's line pitch LP. *Origin:*
W-114, W-861. *Why:* a Portuguese catalogue set its 9 pt figure captions on the 12 pt body's
15 pt grid; once W-861 knew "Figura", the caption was its first line alone, and its other lines
were read into the column of text beside the figure, woven with it (word order).
Only smaller type: a paper's paragraph that starts "Table 6.3 lists …" reads as a caption, and in
double-spaced text (LP twice the body size) it ran on through the whole paragraph and pushed the
table it took below it.

**W-941 A table drawn as shaded cell blocks is no diagram.** *(New in WP-AV; S16, W-114 step 2;
changes W-868.)* Fills (thicker than the tint limit both ways) that tile a grid count as a line
across the cluster for W-868's sidebar test: each starts on one of the column and row edges they
share and ends where the next starts or at the grid's edge, there are two columns or more and
`GRID_MIN_ROWS` rows or more cut at every column edge, and the fills cover `CELL_TILE_SHARE` of
the grid's area or more without overlapping. *Origin:* W-868, W-601. *Why:* a journal drew a
continued table (no "Table N" caption on the page's own line) as shaded cell blocks, one per
cell, with no rules; its cells were short, no line ran across it, and W-868 made it a "diagram":
the first page's table became a chart picture, the next pages' a strip of one column with the
other columns loose text in the wrong order. A diagram's boxes keep a gap, or stand in one row.

**W-942 An axis title under tick labels is a label.** *(New in WP-AV; S16, `growOverLabels`;
changes W-866.)* A line above that is only numbers (an axis's row of tick labels) never makes the
short line under it the last line of a title: W-866 does not hold it back. *Origin:* W-866.
*Why:* a thesis set its charts' tick labels a little larger than its body text; W-866 read the
row of ticks as a title's first line and kept the axis title under it ("pa / I") out of the
chart, but the picture's crop still reached it, so it was both pixels and text (bleed).

**W-943 A caption set as centred verse is still the caption.** *(New in WP-AV; S16, `placeFloats`;
extends W-81.)* When S9 set a float's caption lines as a centred verse block (short centred lines:
"Figure 4 – …" over "Source: …"), and every line of that block is the float's caption, its rows are
read as one paragraph and become the figure's caption. *Origin:* W-81, W-940. *Why:* a book's
two-line centred captions came out as loose centred text after their figure; once W-940 ran a
caption on to its "Source" line, a caption that had been one line (and a paragraph) became two,
and its figure lost it.

**W-980 A caption label alone over its title.** *(New in WP-AX; S16, `findCaptions`, `labelTitle`.)*
A caption that is only its label ("Chart 3.8", "Graphique 3.7", "Abbildung 4", "Figura 1.") takes
the first line under it as its title when that line lies within `LABEL_TITLE_STEP` × the larger
size of the two below the label's baseline, overlaps it across, starts at its left edge or is
centred on it (within an em), differs from it in size (0.6 pt or more) or in weight, holds a word
of two letters or more, is no caption itself, has no rule between, and has no short cell (at most
`TABLE_CELL_MAX_WORDS` words) on its own baseline within 4 em either side (a table's head row).
Not when the label has a piece on its own baseline within 4 em right of it (its title after a tab:
the line under it is the text's), nor when the line under it is plain body-size type of
`FLOAT_PROSE_MIN_WORDS` words or more (running text).
The caption then runs on from the title, in the title's size, as before. *Origin:* W-114, W-861.
*Why:* central-bank and statistics reports set the label in small type alone and the chart's title
under it in a larger face; the title was further than the run-on's 1.6 em and came out as pixels of
the chart (or as loose text after it), and the caption was the bare label.

**W-981 A chart's legend comes whole.** *(New in WP-AX; S16, `legendKeys`, after the label
reach.)* A key is a small drawn mark (at most `LEGEND_KEY_MAX_EM` × B wide, 1.5 B tall) with a line
of words starting within 1.5 B right of it, level with it. When a drawn figure holds a key, the
keys of the same size outside it in that key's column (one left edge, each within
`LEGEND_KEY_STEP_LP` × LP of the last) or row (one level, each within 3 B of the last one's words)
join it with their lines, and the label reach runs again; not when a caption or a line of prose
would come inside. *Origin:* W-114 label reach. *Why:* a legend set under a chart, one entry per
swatch, lost all but its first entry to the label reach's 1.2 LP: the rest came after the picture
as loose lines, cut from the colours they name.

*(Changed in WP-AX, second pass.)* A key is a swatch or a line sample: a mark under 0.2 B wide
and taller than it is wide is a table's column rule beside a cell's first word, not a key. *Why:*
the rules of a ruled table read as a column of keys, and the table grew over the title line above
it, which then came after the table as a note.

**W-983 A table's frame may start a little above its first row.** *(New in WP-AX; S16,
`tableGrid`; with W-130.)* When a table has two or more rules across it, a rule across it (0.6 of
its width) up to `FRAME_TOP_REACH_EM` × B above the box's top also closes the frame, so the rows
under it are cells, not notes. *Origin:* W-130's frame. *Why:* the box ends at the first row's
text; a shaded header cell pads that text a few points under the frame's top rule, so the header
row lay above the first rule W-130 saw and was written under the table as a run-together note
("Rentas ExentasLimite Anual"). It showed once W-980 moved the table's title (which used to lie in
the box) into its caption.

**W-984 A framed table of one column.** *(New in WP-AX; S16, `tableGrid`; with W-130.)* A table
with no column gaps and no inner column rules, but a frame (two rules across it) and two or more
rules between its rows, is a table of one column, one row per ruled band, when every line is one
piece (no gap of `COLUMN_GAP_EM` × B between words on any baseline). A table of several columns
whose gaps W-130 did not find keeps its picture: one column would run its cells together. So does
a frame that holds drawings or images (a path thicker than a rule both ways and narrower than half
the table, or an image inside it): its rows are symbols with their names, and a text table would
drop the symbols. A shaded cell's fill runs across half the table or more and is no drawing.
*Why:* a one-column table
of conditions under shaded group heads found no columns, so it had no grid and was drawn as a
picture of its words; once W-980 made its "Tabla 6." label a caption, the table became a float and
its text went into pixels.

**W-982 (withdrawn in WP-AX.)** A label kept out of a figure's box when it would grow the box over
part of a filled text panel beside it. It reached two files from two publishers in the open sets,
under a round's bar of five from three, so it was taken out before merging (it is in WP-AX's
history). The fault it fixed (a chart's crop taking in a grey bullet panel next to it, blank after
masking) stays open.

**W-1000 A legend taken into a chart still marks its column.** *(New in WP-AY; S16 `detectPageFloats`
marks the lines, S6 `columnGrid` counts them; changes W-117.)* The lines W-981 brings into a
figure (those inside the grown box and not inside the box before it) are marked as legend lines.
They go into the picture as before, but W-117's search for the book's grid gutters still counts
them, as it counted them before W-981 took them. A figure's other lines (labels, tick numbers, the
legend entry the label reach took) are left out of the grid as before. *Origin:* W-117, W-981.
*Why:* a central bank's bulletin sets its charts in the left column with the legend under each
chart; the legend lines were part of what made that column real text (W-24's share) on the pages
that set the book's grid. Once W-981 took them into the pictures, one page fewer showed the gutter,
the grid fell under its count of pages and was lost, and a page whose own gutter search fails (a
column of chart notes beside the body) was read as one column: the notes ("Quelle: SNB") came
inside the body text and split a paragraph mid-word.

**W-1040 A table's frame may end a little under its last row.** *(New in WP-BA; S16, `tableGrid`;
with W-130, W-983.)* As W-983 does at the top, a rule across the table (0.6 of its width) up to
`FRAME_TOP_REACH_EM` × B under the box's bottom also closes the frame. *Origin:* W-983. *Why:* the
box ends at the last row's text; a rule drawn a few points under it (cells padded at the bottom)
was outside the box, so the frame closed at the rule under the header and every row of the body
was written under the table as one run-together note.

**W-1041 A table's frame may be open at the bottom.** *(New in WP-BA; S16, `tableGrid`; with
W-130.)* When the frame (the rules across the table) holds `OPEN_FRAME_HEAD_LINES` lines or fewer
(a top rule and the rule under the header, the table running on to the next page), the lines under
it are its body, not notes, as long as they stand in columns: line by line from the rule down,
each line is taken while the lines so far keep a white gap of `COLUMN_GAP_EM` × B that no word
crosses, as many gaps as before, and the line starts within 2 × B of the last; the first line that
crosses those gaps (a note across the table) ends the body, and it and the lines under it stay
notes. The body is taken only when it has more lines than the header. *Why:* a table that runs over
a page break has no bottom rule on its first page; its whole body went under it as one note.

**W-1042 A rule drawn a cell at a time is one rule.** *(New in WP-BA; S16, `tableGrid`; changes
W-130.)* Level rule pieces that meet (the next starts within `RULE_JOIN` pt of the last one's end)
make one rule. A rule across the table made of such pieces (0.6 of its width together) ends the
header as a single rule of that width does. A short rule under a header word may be any piece or
any run of meeting pieces; the one centred nearest the word is taken, and the word spans the
columns whose words that rule lies under (more than half of each column's width), not the column
gaps its ends reach into. *Why:* journals that draw each cell's border apart (one piece per
column) had no rule "across" the table, so the header stopped at its first row and the column
heads were written in the body; a group heading ("Type of ultrasound") over two columns found only
the piece under one of them and spanned one, or spanned a third column whose gap the rule's end
reached into. Booktabs' trimmed rules under adjacent groups do not meet, so they stay apart.
Pieces end the header only when together they run the table's whole width (within B at each
end): a row border drawn under the right-hand columns alone, beside a cell that spans rows, is
none. And a border drawn a cell at a time is drawn under every row, so it ends a header of more
than one row only when the rows over it are bolder than the rows under it (half their words more):
in a table carried over from the page before, it ends the first row of data, cut over several
baselines, which would come out as a header of two or three rows.

**W-1043 Head cells wrapped over two lines.** *(New in WP-BA; S16, `tableGrid`; with W-130.)* When
every cell of a table's first row runs on into the cell under it (the lower cell's first line is
level with it at its left edge, centre or right edge within B, and starts in lower case, or the
upper cell ends in a hyphen), the first row joins the row under it. Not when a rule lies between
the two rows, a rule lies under one of the first row's words (a group heading), or one of them
crosses a column gap (a heading that spans columns). *Why:* a head cell set over two lines whose
first line stood alone on its baseline ("Groups (mean ± SD," over "lives)", "Tipo de" over
"relação") made a first row of fragments and mostly empty cells; the real column heads came under
it, written in the body.

**W-1044 A float's line its crop leaves out is text.** *(New in WP-BA; S16, `detectPageFloats`;
with W-114.)* After a picture's crop is cut (`cropBox`), a line the region took whose centre lies
outside the crop and that holds a letter or a digit goes back to the page's text, as W-821 does
for a figure that is not made. A region written as a table of cells (W-130) keeps its lines: they
are its cells, and an equation keeps its lines: its crop is cut to its ink later, and a big
bracket's pieces (their boxes the font's full height) have their centres outside the crop while
drawn inside it, so giving them back left them both drawn and printed (bleed). *Why:* `cropBox` cuts the crop short at the page's text or a caption between a
region's parts (a table's rows and notes above a chart's caption, in one box with the chart; an
address block beside a picture of a form); the lines past the cut were in no picture and in no
text, and the content check did not see the loss, since it counts every word inside the region's
box as the picture's. A scrap of two characters or fewer stays (a symbol S3 set apart from its
caption line, written alone as a paragraph, cut the caption in two), as `cropBox` already skips
such scraps. So does a line whose letters (`tightBox`) the crop still cuts into: drawn in the
picture, it was printed beside it as well (a badge's top line over a photo's edge, a bleed).

**W-1046 Prose under a picture's drawing is text.** *(New in WP-BA; S16, `detectPageFloats`,
`cutProseOff`; with W-1044, W-821.)* After the crop is cut, the lines a figure or a pictured table
took that lie wholly under everything drawn in the crop (paths and images) are looked at from the
drawing down: from the first of them that is prose (`FLOAT_PROSE_MIN_WORDS` words of letters or
more) on, they are cut off the crop, and W-1044 gives them back to the text; the same over the
drawing, from the last prose line up. Lines between the drawing and that first prose line (an
axis title) stay in the picture. A region with nothing drawn (a picture of words alone) keeps its
crop, and so does one the cut would leave under a figure's least size (W-821 would drop the
drawing with the words). *Why:* a chart's notes ("ICT = information and communication
technology, …", "Each cell shows the substance score …"), a cost note under a pictured table and a
source line under a photo were in the region's box under the drawing and were written only as
pixels: on a small screen they were unreadable and could not be searched or read aloud.

**W-1045 Rows over a frame that starts under them.** *(New in WP-BA; S16, `tableGrid`; with
W-130.)* When the frame (the rules across the table) starts under some of the table's lines, the
lines over it that keep its columns are its rows, not notes: line by line from the frame up, each
line is taken while no word of it crosses a column rule (or, with none, a white gap the framed
rows keep) and it starts within 2 × B of the line under it; the first line that crosses one (a
caption, a title across the table) stops the walk. The top line taken must stand in two columns or
more, or it is given back (a lone label over one column stays a note). *Why:* tables whose upper
borders are drawn thicker than a rule (a heavy top border and header border, 2 pt bars) had their
frame start at the first thin rule, far down; the header and the rows over that rule were written
under the table as one run-together note, and the body came out with no header.

**W-1047 The frame alone when the rows over it leave no grid.** *(New in WP-BA; S16,
`tableGrid`; guards W-1045.)* The rows W-1045 takes over the frame are a guess. When the grid with
them fails (a heading across the columns that was the frame's first row is no longer first, and
crosses the column rules under the header; too many empty cells), the grid is built again from the
frame alone, as before W-1045, and the rows over it are notes. *Why:* a form whose frame started
under its name lines came out as a picture of the whole table (a table turned to pixels, its text
lost to the reader) once W-1045 took those lines.

*(Changed in WP-BA.)* It also guards W-1041: the body W-1041 takes under an open frame is a guess
too, and when the grid with it fails (a cell of stacked lines, too many empty cells), the grid is
built from the frame alone, the lines under it notes, as before W-1041. *Why:* a manual's table of
functions, whose open frame held only the header, came out as a picture once W-1041 took its body.

**W-1048 A banner over the columns is a line above the table.** *(New in WP-BA; S16,
`tableGrid`, the XHTML writer; with W-130.)* A first header row that is a banner, not column
heads, leaves the header and is written as a line above the table (`TableGrid.lead`, a
`<p class="table-lead">` between the caption and the table): one cell across every column (a
title), or a row whose only words are a label ending in a colon and its value ("Dependent
variable: a formula", in one cell or in two). It applies only to tables of three columns or
more that keep two body rows; a row of column heads, one of them ending in a colon, has three
cells or more and stays. *Why:* as a column head, a narrow screen wrote the banner before every
value of the columns under it ("Dependent variable:: 0.123"), on every row of a regression
table.

*(Changed in WP-CR.)* The lines the frame leaves out over its top join the lines above the table (W-1266).

**W-2180 The line over a reference list is its heading.** *(New in WP-ID; S14
`referenceHeads`, S16 `referenceTitle`, `opensReferences`; with W-55, W-56, W-1060.)* A line that
says only "References", "Bibliography", "Works cited" or the like, with a reference list right
under it, is a heading and stands in the contents, whatever kept it from being one: it is the only
line in its style, it stands on one of the first pages, the PDF's outline leaves it out, or it was
read with the first entry as lines of verse. At least three of the paragraphs or list items under
it, and a third of them, must open with an author or a number and carry a year; without them the
line stays as it was, and "Sources" and "Literature", which also head prose, are left alone. So
does a line with the rest of a sentence from the page before under it: it was read too early. It
takes the level of the heading nearest in size in its own face (bold, italic, capitals; up to
1.25 times larger or smaller), else of the nearest that is not larger, else the level under the
smallest. Letters drawn apart ("r ef erenC e s") are closed up to the word.

**W-1060 Every reference list in a book, not only the last.** *(New in WP-BB; S16,
`markReferences`, `referenceRanges`; with W-115.)* Besides W-115's own list (the last
"References" heading and what follows it), every heading, or heading-like line, that names a
reference list in a common language ("Bibliography", "Bibliographie", "Referências
bibliográficas", "Literaturverzeichnis", "Works cited", "Sources"...) starts a list of its own
that runs to the next heading of its level or above, when its paragraphs look like entries: three
or more blocks at the left margin that open with a capital, quote, bracket or digit, and among
them a fifth (a third under the weaker words "Literature", "Literatur", "Sources", "Quellen") that
read as entries (an author and a year, or a marker). Each list gets W-115's treatment: entries
split across pages or columns are joined, entry classes and back-links set. *Why:* edited volumes
close every chapter with its own bibliography; only the last one was marked, so the others kept
entries cut at page breaks and glued together ("... 2004. Bhabha, Homi K. 1994 ...") and their
reference numbers linked into the body.

**W-1061 One paragraph that holds several entries is cut at each entry.** *(New in WP-BB; S16,
`entryStarts`, `splitEntries`; with W-115, W-1060.)* Inside a reference list, a paragraph is cut
before a line at the column's left margin that opens like an entry (an author's name, "Surname,
Initials" or "Surname, Firstname", or a marker) when the line before ends an entry (a stop, a
bracket, a digit or a URL; not a hyphen or a comma). In a list without a hanging indent (where
nothing but the start tells entries apart) the line before must also end in a stop or bracket, and
the line must hold a year within its first 80 characters. (Changed in WP-HI) After an entry that
opens with a label ("2.", "[7]") only a line with a label starts the next: a journal's name at the
margin ("Surgery Rep. 2019; …") reads like an author. *Why:* in flush or tight lists, S9 has no
indent to break on, and several entries ran on as one paragraph.

**W-2182 Entries run together, by author and year.** *(New in WP-ID; S16 `entryStarts`; with
W-1061.)* W-1061 knows an entry by a surname with initials or by a label. In a list with indents, a
line also starts an entry where it opens with authors with full first names, or a body, and their
year follows within four lines ("Hill, Anna, and Bea Lake. 2008.", "Agency (2023)."), or with a
long dash for the authors above and a year ("———. 2018."). The indents may be the other way round,
first lines set in and the others at the margin: a line set in as far as the first one, after a
line at the margin that ends an entry, or after an entry of one line, starts the next. A paragraph
whose first line alone is set in, and opens an entry, is one entry whatever its other lines open
with ("Sleep Med. 1 (1). 2015."). In a list with numbers only a number opens an entry. Entries
that open with the same authors are parted too: the search for an entry's first words used to find
the entry before it. What else a page prints below or beside the list (a licence, the authors'
addresses, a running foot) is not joined to an entry: none of its lines has a size of the entry's
(within 5%; the entry's one link may have its own), it stands word for word outside the lists too (a
running title; not an entry printed again there, or the line after one), or it follows a blank in a list with numbers and has none. In a list with numbers,
W-1334 does not take the next number for a page or an issue. Rows read as verse (W-1062) are small
type where the list's other entries are.

**W-1062 Entry rows read as verse go back to entries.** *(New in WP-BB; S16, `verseRows`; with
W-115, W-1060.)* Inside a reference list, a verse block that is not centred and has one row per
line becomes one paragraph per row, then W-115's joins and W-1061's cuts apply. *Why:* a list with
hanging indents and short entries looks like verse to S9 (indented rows), and came out as one block
of lines with the entries' turnovers as separate rows.

**W-1063 An author the outline names is a byline, not a heading.** *(New in WP-BB; S14,
`outlineBylines`, `isAuthorLine`.)* With an outline, a heading it placed (no chapter label) whose
text is only names ("Ana Luiza das Chagas Nogueira", "Isabel Hernández Arteaga, Colombia Pérez
Muñoz", affiliation marks allowed) becomes a byline paragraph and leaves the contents when it sits
just under a title on the same page (a heading, or a short paragraph with no stop at the end, past
other author lines) and is not followed on that page by running text (W-765's length). Its entry
goes to the printed title just above it when no heading sits above it on the page and that title
is a short paragraph (W-44's length) with no stop at the end; else it is dropped. Once the outline
is seen to name authors, other entries that are only names and point at a block whose text does
not hold them leave the contents too. *Why:* edited volumes bookmark each chapter's authors under
its title; they came out as one heading per author, as nav entries, and (when the title itself was
not in the outline) as the chapter's only entry in place of its title.

A line whose capitalised words are, for half of them or more, words the book's text sets in lower
case ("Ein Erfahrungsbericht", a subtitle) is no author line here, and stays; nor is a line set at
HEADING_SIZE_RATIO times the body size or larger (a section's head in a manual, a feature's title).

**W-1064 A chapter's reference list ends at a page with no entry.** *(New in WP-BB; S16,
`pageEnd`; with W-1060.)* A list W-1060 finds runs to the next heading of its level, but it ends
before the first later page whose text holds no block that opens like an entry (an author, a
marker, or a year in its first 80 characters). *Why:* when the next chapter's title is not a heading
(or the book ends with a back cover or the authors' notes), the list ran on and its text was set as
references.

**W-1100 A display word's last letters held apart rejoin it.** *(New in WP-BD; S3,
`attachDropcaps`, `endsAtCap`; with W-10, W-107, W-443, W-880.)* A run of one or two letters big
enough to be a drop-cap candidate that no rule attaches as a drop cap, and that starts no line, goes
on the end of a line on its baseline (within a quarter of its size) in its size (within a tenth)
whose last run ends in a letter and stops at most half the letter's size before it (or overlaps it
by a quarter at most). It is spaced as S2 spaces two runs (no space, or a word space where the gap is
one, or wherever a space character is drawn in the gap, however narrow: a display line's last word
set apart, "Raspberry" + "Pi"); a gap S2 would read as a tab leaves it alone. Candidates are taken left to right along each
baseline, so two letters held apart both rejoin. *Why:* magazines set titles in display type whose
last letter or ligature is drawn as its own run ("EDITORI" + "A" + "L", "ORTE DER FORSCHUN" + "G",
"Wassersto" + "ff" + "aus Abfall"); held as drop-cap candidates and then let go, each became a line
and a paragraph of its own, and the title lost its end.

**W-2126 A short word of a title set apart is no drop cap.** *(New in WP-HX; S3, `titleWord`; with
W-10, W-107, W-2125.)* Two letters are not held back as a drop-cap candidate when another run that
starts with two letters or more stands on their baseline, in their size (both within
`DROPCAP_REST_BASELINE_EM`), less than a tab gap away, and W-2125 closed letter spacing in one of the
two (`setApart`). The text beside an initial is smaller than the initial. Titles that kerning breaks
into pieces are left as they were: their lines are found from the pieces held back, and taking them
all in wove the lines of a magazine's columns together. *Why:* in "The Art of War", set with wide
word spaces, "of" was taken out of the row, and the gap it left split the title in three lines.

**W-1101 A folio half way down the side margin is a page number.** *(New in WP-BD; S5,
`sideFolios`; with W-18.)* On a page with five or more lines of prose (three words or more), a bare
number of at most four digits, no larger than the body size (within SAME_SIZE_TOL), lying wholly
outside the span of that prose by a body em or more on the left or right, is a W-18 candidate like a
row at the top or bottom edge, but only when it is the only such number on its page: a column of
numbers beside the text (an index's or a table of cases' page references) is not a folio, even where
one of them happens to count with the pages. W-18's constant offset across pages still decides, and
W-18's display-type exclusion still applies. *Why:* magazines print the page number in the outer margin
level with the text; it was not at a page edge, so W-17 never looked at it, and it stayed in as a
paragraph that cut the sentence beside it in two ("... teilweise in" / "7" / "mehreren Schichten").

**W-1102 A soft hyphen that ends its line is a visible hyphen.** *(New in WP-BD; extractor,
`formMarkLag`, `lineEndHyphen`; with W-924, W-15.)* Following the operator list as W-924 does, a
glyph mapped to U+00AD (soft hyphen) drawn with a width after a letter or digit, with nothing drawn
after it before the line moves (Td, TD, T*, Tm, BT, ' or "), marks the end of the pdf.js item that
ends where the hyphen starts (within 0.5 pt, on its baseline, ending in that letter): the item gains
a "-" and the hyphen's width, unless text starts on that baseline within half an em
(SOFT_NEXT_EM) after the hyphen: some producers draw each word on its own with a soft hyphen as
the word space, and those lines go on. The line-end hyphen join then rejoins the word. Upright
text only.
*Why:* pdf.js leaves a soft hyphen out of its text, so a word hyphenated at a line end with U+00AD
(common in German and Italian magazines) lost its visible hyphen and was joined to its second half
with a word space ("Verord nung", "Grundsiche rung", "unter suchen").

**W-2128 Many lines tell a poem that one stanza does not.** *(New in WP-HX; S9, `poemSegments`,
`isPoemBook`; with W-38, W-744, W-802.)* Verse that begins its lines with small letters unless a
sentence begins there (Italian, Finnish, Spanish and much modern verse) looks, three lines at a time,
like prose wrapped to its own measure. So neighbouring segments of about one width
(`POEM_WIDTH_RATIO`) are measured together by two shares: of the lines whose sentence runs on into a
small letter, those that had room for the next word within the segments' own widest line; and of the
phrase marks (comma, stop, colon), those at a line's end. Justified prose has no line with room, and
ragged prose has one mark in five or so at a line's end; a poem has both (`POEM_MIN_ROOM`,
`POEM_MIN_ENDS`, `POEM_MIN_SCORE`) over `POEM_MIN_PAIRS` lines (and `POEM_PAIRS_SHARE` of all)
and `POEM_MIN_MARKS` marks. A third
measure keeps ragged captions out: some right edge explains where nearly all lines of a paragraph
stop, each at the last word that fits; for a poem no edge explains more than `POEM_MAX_FIT` of them.
A long poem in a short metre of even lines has little room, so `POEM_ENDS_MARKS` marks with nearly
all at line ends (`POEM_ENDS_ALONE`) do too. Its segments of two lines or more are verse, but not a
title among them (no phrase mark at a line's end, no sentence that runs on) nor pieces of a formula (a
line without a word). In a book
of poems, where `POEM_BOOK_MIN_PAGES` pages and a share of `POEM_BOOK_SHARE` are poems by this test,
fewer lines do (`POEM_BOOK_MIN_PAIRS`), by the sum of the shares alone (`POEM_BOOK_MIN_SCORE`).
Outside such a book, lines with a list item among them are no poem. A word broken over a line's end
makes it prose. *Why:* the Divine Comedy and
the Kalevala came out as prose, five of six line ends gone. *Could go wrong:* a list of phrases that
each end in a comma keeps its lines, which is how it is printed.

**W-1103 A deck or caption wrapped to its own measure is no verse.** *(New in WP-BD; S9,
`wrappedToOwnMeasure`; with W-38, W-961, W-963.)* A segment is not verse when, at every break where
no sentence ends, the line had no room against the segment's own widest line for the next line's
first two words (W-961's ragged test, or W-38's where W-961 defers to it), and at least once a
sentence runs on into a lower-case line at the same left. A segment with a capital after a line that
ends in a comma, semicolon or colon, with letters of an unspaced script, or with fewer than
WRAP_MIN_WORDS words of two letters or more a line on average (an address, index entries, a
display's symbols: short lines that have no measure to wrap to), or with a relation sign set between
spaces on a line (= < > ≤ ≥ ≈ ≠ ≡: equations set one to a line, whose indices run into their
letters and make many "words"), keeps W-38's reading.
*Why:* a magazine's deck, standfirst or caption is a ragged box set narrower than its region; W-963
reads such prose only when it fills its column, and measured against the region every line had room,
so it read as verse, one line to a paragraph. Verse breaks by choice where it had room, and a stanza
capitalises its lines.

*(Changed in WP-BI.)* A web or mail address counts as one word, not the several its dots and
slashes cut it into (an affiliation block "University …, Colombia" / "https://orcid.org/…" /
"e-mail" read as prose). And the run-ons are counted in two kinds: after a line that ends a clause
(a comma, semicolon or colon) and after a line that stops in a word. Two or more of the first kind,
more than of the second, are verse, not wrapped prose: a measure cuts a sentence wherever a word does
not fit, while verse ends its lines on clauses ("…, / liebe Studierende, / sehr geehrte Damen und
Herren!", a stanza whose lines end in commas). One clause run-on alone is no evidence: a German
sentence runs on into capitalised nouns, which W-1103 does not count. *Why:* verse quotations,
salutations and poems were run into one paragraph.

**W-1080 One mono line on its own is code.** *(New in WP-BC; S9 `paragraphsOf`; changes W-41.)*
A paragraph of a single line that is all mono (W-59), in a book whose body is not mono, becomes a
one-line `<pre>`, unless the line is in display type (W-848), wholly bold, a contents entry
(W-66) or a scene break (W-68), and unless it does not read as code (`codeLike`). It reads
as code when it has more than one token, holds a mark prose rarely uses (a matched pair of
brackets, braces or angle brackets, one of `=|\$#_~*"'+%^@` or a backtick, a slash with no space
on one side, a prompt `>`/`name>` at its start, an option sign `-x`/`--x`, a dotted name `a.b`), holds no
e-mail address, and is not prose: FLOAT_PROSE_MIN_WORDS words of letters or more (W-114's prose
line) making most of its tokens. A URL cut over a reference's lines, an e-mail address, a form
number, an ISBN, a contents line "CHAPTER 1 – TITLE / 36", a caption or a line of prose cut
mid-parenthesis set in mono belongs to what is around it: a
paper's reference list lost its links to one-line code blocks, and a book set its body lines
in a mono face. *Why:* manuals set a lone command between two prose paragraphs
("ls | xargs mv -t ../d --", a synopsis, a path). W-41 asks for two mono lines, so the command
was a prose paragraph; S11 then dropped its mono as the paragraph's own style (W-60 marks only
what differs from the paragraph), and S14 read the short line as a heading-like line: the
reader got a command in the body face, in bold, indented like a paragraph.

**W-1081 Symbol-font bullets are bullets.** *(New in WP-BC; S2 `mapDingbatBullets`, before
W-108; changes W-62.)* A run of one character in a symbol or dingbat font (its name,
without the subset prefix, starts "Symbol" or holds "Wingdings" or "Dingbats") whose code is a
bullet in that font is written as that bullet's character. The code is the character itself or,
for a private-use character U+F000–F0FF, the character less U+F000 (W-108's convention). The
codes: Symbol B7 •; Wingdings 6C ●, 6D ❍, 6E ■, 6F □, 71 ❑, 72 ❒, 76 ❖, 9F •, A7 ▪, A8 ◻, D8 ➢,
FC ✓; ZapfDingbats 6C ●, 6D ❍, 6E ■, 6F ❏, 71 ❑, 72 ❒, 75 ◆, 76 ❖ (the fonts' published charts).
W-62's bullets and S14's bullet markers (`BULLET_MARKER`) take ❍ ❑ ❒ ❖ ◻ ◆ ❏ ✓ too. *Why:* Word and InDesign set
list bullets in these fonts, and pdf.js gives a subset font's code as private use (a box in
every reader, and a `replaced-glyph` finding) or as the plain letter ("r Leave behind any
belongings."). Either way W-62 saw no marker: the list came out as paragraphs that each began
with a stray symbol or letter.

*(Changed in WP-CH.)* A lone U+F0B7 in a font named only by its resource ("F7", "CIDFont+F7",
"T1_0") or not named at all is a bullet too: it is Symbol's bullet code, which Word writes in a
symbol font that some producers leave unnamed. A font with a real name is left to its own
encoding (W-1246).

**W-1120 Kana marks are unspaced; cell, note and caption lines join as prose does.** *(New in
WP-BE; `UNSPACED_CHAR` in scripts.ts, S18 `linesToInlines`; changes W-08, W-40.)* The prolonged
sound mark "ー" (and its half-width form "ｰ") and the voicing marks ゛゜ count as unspaced-script
characters: Unicode files them under no script, though they only stand inside a kana word. The
lines of a table cell, a table note, a footnote or a caption tail (`linesToInlines`) join with
W-40's test: no space between two unspaced-script characters, or beside CJK punctuation. *Why:*
a Japanese line broken before "ー" came out "グロ ーバル", "エネルギ ー"; and W-40 held only for
paragraphs, so a wrapped Chinese or Japanese cell, note or table head read "气候 变化成本",
"消費者物価指数 （除く生鮮食品）", "俄罗斯 卢布". Measured on the open multilingual dev set in round WP-BE.
These lines mix Latin and CJK more than paragraphs do, so here an ellipsis "…" or "‥" (which
Latin text uses too) joins without a space only when the other side is CJK
(`joinsWithoutSpaceInLine`): "Looking back now…" + "Daniel:" keeps its space. The narrow fit
pass (W-135, epub-narrow `longestWord`) breaks Chinese and Japanese text beside any character:
a cell's unspaced run is no single word, and once its lines joined without a space, five-column
Chinese tables were measured as too wide and set as row blocks.

**W-1121 Thai keeps its spaces.** *(New in WP-BE; S2 `cleanText`, `insertSpaces`; `CJK_CHAR`,
`FOLLOWING_SIGN` in scripts.ts; changes W-08.)* W-08's two space rules for unspaced scripts (a
space character between two such characters is letter-spacing and is removed; no space is ever
inserted beside one) now hold for Chinese and Japanese only (Han, kana, Bopomofo). In Thai, Lao,
Khmer and Myanmar a space parts phrases and sentences, and a pen move beside a Latin word or a
number is a word space: both are kept as for spaced scripts. No space goes before a Thai or Lao
vowel sign or mark that follows its consonant (า ะ ำ, the vowels above and below, tone marks): no
word starts with one, and a font that draws the ring of "ำ" apart leaves a gap there ("ส านัก").
Line joins (W-40) are unchanged: a Thai line still joins the next without a space. *Why:* Thai
prose lost every phrase space ("3 ถนนราชดำเนินนอก แขวง…" read "3ถนนราชดำเนินนอกแขวง…", "ณAnaheim",
"2.4บทความ"); KOReader then broke lines mid-word and justified them with wide gaps.

**W-1122 Contents titles in other scripts; the converter's own words in the book's language.**
*(New in WP-BE; S16 `isContentsTitle`, S10, S18 `oneContents`; `epub/labels.ts`; changes W-77,
W-102, W-87, W-75.)* The contents title is also known in Chinese (目录, 目錄, 目次), Korean
(차례, 목차), Thai (สารบัญ), Arabic (المحتويات, الفهرس, فهرس…), Persian and Urdu (فهرست…),
Hebrew (תוכן עניינים), Hindi (विषय सूची…), Bengali, Tamil, Greek, Ukrainian and Bulgarian;
`tidyTitle` closes up a letter-spaced title only when it is in capitals of a cased script (an
uncased title counted as "all capitals"). A contents block with no printed title, the nav
document, the toc landmark and the heading over the notes the book gathers at its end take the
book's language (`contentsLabel`, `notesLabel`: zh by region, ja, ko, th, ar, fa, ur, he, hi, mr,
ne, bn, ta, ru, uk, be, bg, sr, mk, el); any other language keeps "Contents" and "Notes". *Why:*
an unknown printed title became the block's first entry under an English "Contents" heading;
Chinese, Japanese, Hebrew and Arabic books showed English "Contents" and "Notes" headings.
W-765's running-text test (a page before the contents with a paragraph of more than
RUNNING_TEXT_WORDS words keeps its headings) now counts words with `wordCount`: a Chinese
paragraph has no spaces and counted as one word, so once "目录" was known, a summary page before
it lost its heading to the title page.

**W-1123 Other leader dots; right-to-left contents rows read from the right.** *(New in WP-BE;
S16 `pageRows`, `LEADER_ENTRY`, S18 `cleanLabel`; changes W-66, W-101.)* Contents leaders may
be drawn with "…", "·", "・", "･", "‥" or "⋯" as well as full stops: an entry ending in three or
more of them and a page number takes the number, and a row of two or more at an entry's end is
dropped. An ellipsis set apart before full-stop leaders is the title's own ("Theorems,
Lemmas, … . . . 54" keeps its "…"). The pieces of a contents row whose pieces are mostly right-to-left are put in order
from the right edge: the section number set apart at the right comes first and the page number
at the left last, where the leader test looks for it. *Why:* Russian, Korean and Japanese
contents set with ellipses and middle dots kept their leaders in every entry and lost their
page numbers ("Введение………… 5"); a Hebrew row read "title ..... 5 1." and was not an entry.

**W-1124 Thai, Lao, Khmer and Myanmar paragraphs are set ragged.** *(New in WP-BE; epub
`xhtml.ts` paragraphs, `writer.ts` stylesheet; `breaksOnlyAtSpaces` in scripts.ts; an exception
to W-106.)* A paragraph with no alignment of its own whose letters are at least half Thai, Lao,
Khmer or Myanmar gets the class `ragged` (`text-align: left`; these scripts run left to right).
*Why:* these scripts write words without spaces and use a space between phrases, and readers
(KOReader among them) break such lines only at those spaces. Once W-1121 kept the spaces, a
justified Thai line opened wide gaps between its few phrases ("2565        นี้", "หลาย      ๆ").

**W-1140 A contents title over several rows.** *(New in WP-BF; S16 `turnoverRows`; changes
W-847.)* Rows with no page number that sit above an entry on its page, in the same size, bold and
italic, at its left or further in, and that are not labels, are part of the entry when either of
these holds:
- one PDF link covers both rows;
- the step between them is at most CONTENTS_TURNOVER_STEP times the usual step between that look's
  entries on the page (the median, from at least two steps), and at least 1 pt less than it.

A row that opens with a section number ("7 ", "２ ", "4.1 ", in any script's digits) starts an
entry of its own and is never a turnover: an entry printed with no page number above a numbered
one is set as close as a turnover, and the two were joined into one entry that matched neither
printed row. A subtitle under an entry (W-1142) is set apart from its link by a space before the
line break, so text taken from the page keeps the two words apart.

*Origin:* new. *Why:* a long title set over two or three rows became a parent item with no link,
and its last row became the child: "Leadership in a Fragmenting" / "Higher Education System" (two
entries), or bold chapter titles over three rows each.

**W-1141 A chapter label over its entry opens it.** *(New in WP-BF; S16 `turnoverRows`; S14
`isLabel`.)* A row that is a label ("Chapter 3", "Capítulo 2", "Part II") with letters, has no
number, and sits on the entry's page just above it (a gap of at most the entry's size, its left
within one size) is put in front of the entry's text. The entry still finds its heading by its
title alone (`ContentsRow.title`) when the whole text does not match. *Origin:* new. *Why:* the
label row was an entry with no link of its own, at a level above its title.

**W-1142 Subtitle and author rows stay in their entry.** *(New in WP-BF; S16 `turnoverRows`,
`ContentsEntry.after`; epub `renderContents`.)* Rows with no page number just below an entry on
its page (each gap at most the entry's size, left at or past the entry's), set smaller (under
0.95 times its size) or in italic under an upright entry, are kept with it. They must not be
labels and must not open with a section number. They are shown after the entry's link, on a new
line. A row that a following entry's title turns over (W-1140) is not taken. *Origin:* new.
*Why:* an edited volume's author names and a chapter's subtitle became entries of their own, with
no link, at a level under the chapter.

*(Changed in WP-BI.)* Each kept row is a line of its own (a `<br/>` between them), unless it turns
over the row above: it opens in lower case, the row above ends in a hyphen, or the row above had no
room for its first word against the entry's right (FIT_SLACK_EM). *Why:* the authors of a chapter
and their affiliations ran together on one line ("Ana Pérez Gómez Universidad del Valle Juan Ruiz").

**W-1143 A contents over facing pages keeps its levels.** *(New in WP-BF; S16 `pageShifts`,
`linkContents`.)* When a contents page's entry lefts (two or more groups) all match the groups
already seen once moved by one shift, and match more of them that way than unmoved, the page's
lefts are read with that shift for levels. *Origin:* new. *Why:* with mirrored margins the
second contents page sits a few points over, and its chapters read as sections of the last
chapter on the first page.

**W-1144 A contents row with no page number links by its title.** *(New in WP-BF; S16
`linkContents`.)* A row with no number that is no label is linked to a heading only when its
whole title matches (OUTLINE_TITLE_MATCH). The heading must lie between the page of the last
linked entry and the page of the next numbered entry (CONTENTS_PAGE_TOL), and the search runs only
when that page is known. *Origin:* new. *Why:* part titles printed with no page number ("PART ONE
| CHOOSING A CAREER") were text with no link, though the book set them as headings.

**W-1145 A page number set in the title's piece.** *(New in WP-BF; S16 `numberedRows`.)* A row
that ends in a page number after two or more leader dots, or after a word space with an arabic
number, is an entry when two or more entries on its page end within half its size of its right
edge. With a word space alone, the title must not end in a digit, or a digit and a stop or comma
("TERRITORY 1 0" is a page number set letter-spaced, "53, 54" an index's list of pages). A lone
leader dot left before the number goes with it. The dropped number is the same right-column page
number W-102 drops after a tab gap. *Origin:* new. *Why:* some producers draw a short title, its leaders and its number as one
piece ("9.1 Package loading 64"), and the row lost its number and its link while the others had
theirs.

**W-1146 Heading-like text a contents entry names becomes a heading.** *(New in WP-BF; S16
`linkContents`, `candidateRef`, `promoteHeadings`; changes W-102 and S14's demotion of headings
that no outline entry names.)* An entry may link to a paragraph in two cases: text S14 left as
`heading-like`, or a plain paragraph of at most HEADING_MAX_WORDS words. The link must come
through the entry's PDF link target page or its printed page (never its title alone), and the
paragraph's whole text must match the title (OUTLINE_TITLE_MATCH). The paragraph then becomes a
heading. Its level is that of the nearest entry above it that links to a real heading, plus the
difference in depth:
- by section number ("4" → "4.1" → "4.1.1");
- or else by the contents' indent levels.

A plain paragraph must be at least one level deeper than that heading. A paragraph or entry that
opens with a caption word and a number ("Tab.: 8 …") is never promoted. The result must be level
2 to 6. Otherwise the entry stays unlinked, because a link to a paragraph is no contents link.
When the link target page or the printed page holds a heading, the heading wins over a
paragraph that repeats the title (a running title left in the text). The new heading goes into the nav under the nearest shallower entry before
it, in reading order, within NAV_MAX_DEPTH. Entries the nav had put under the heading before it
that come after it in the book ("6.3.2" under "6.2" while "6.3" was missing) move under the new
heading when the printed contents lists them after it. When one of them is listed before it (a
list of boxes after the sections: "Box 6" inside chapter 4, whose "4.5" is listed earlier), the
paragraph is not promoted and its entry stays unlinked. *Origin:* new. *Why:* outlines that list
only the chapters left a book's sections as paragraphs. Their printed contents entries linked to
those paragraphs (nav-on-heading misses), or stayed unlinked, and the contents menu had no
sections. A new heading set after entries that belong under it put the nav out of book order
(contents-order).

*(Changed in WP-CR.)* A block made only of a float's caption lines is never promoted, and the
entry that takes it is left unlinked (W-1267).

**W-1147 The printed page numbers read through the entries the title finds.** *(New in WP-BF;
S16 `entryPages`; changes W-102 (b) and W-1144.)* Each numbered entry whose whole title matches
text on one page only (OUTLINE_TITLE_MATCH; a heading, or a paragraph W-1146 may take) gives the
offset between its arabic number and that page. The entries then read arabic numbers with the
offset most of them share when all of these hold:
- at least TOC_MIN_ENTRIES entries give an offset;
- more than half of them share it;
- it fits more of them than the page labels do.

*Origin:* new. *Why:* when S5 could not read a book's folios, the page labels stayed the physical
page numbers. Every printed number then pointed a few pages early, so W-102 (b), W-1144 and
W-1146 looked on the wrong pages.

**W-1160 A band of a figure is split again where its pieces no longer meet.** *(New in WP-BH;
S16 `graphicClusters`; changes W-114's band cut.)* After the cut at prose lines and headings,
each band's pieces are grouped again by the cluster gap (FLOAT_CLUSTER_GAP_EM × B, or
overlapping; pieces of one W-864 chart grid stay one group). A band is split into those groups
when two or more of them hold an image of two em (2 × B) or more on its longer side (an icon or
a broken picture's placeholder is no picture here); otherwise it stays whole (a drawing inside a frame of
thin pieces keeps its frame). *Origin:* new. *Why:* a page-tall decorative stroke or a frame
chained a portrait beside an article's title and a photo a column away into one cluster. The
cut moved the stroke to another band but left the two pictures together, so one "figure" held
the title, the deck and the byline set between them, as pixels only. Placeholder icons in a web page's
strip of article cards split that strip into one cluster a card, and the cards' headlines went
into a picture; the two em floor keeps such a band whole.

**W-1161 The column's text wrapped round a drawing stays text.** *(New in WP-BH; S16
`flowLines`, run after W-822.)* In an uncaptioned figure, a line carries on the column's running
text when, walking from a prose line outside the figure (body size, FLOAT_PROSE_MIN_WORDS words
or more), it is the next line above or below one already reached: within half a point of its
size, bold alike, baselines under FLOW_PITCH × its size apart, overlapping it across half the
narrower line's width or more, with no other line between. The walk goes on through the column's other lines outside the figure. A
line is taken only at body size, with two words of letters or more, and running out past the
figure's drawn pieces by half an em on one side, as a line set round a drawing does (a line
inside a frame does not). Only a drawn figure (no image in it) is walked: text set over a
photo's edge is W-822's and W-1164's. The lines taken leave the figure as W-822's do: they stay text, do
not cut the crop, and are masked out of it; the figure ends at its own ink. When all the
figure's ink is then its lines' own marks (an underline under a line, thinner than a fifth of
its size, from a fifth of a size above its baseline to half a size below; a bullet under half a
size square, ending within 1.5 sizes left of a line's start, level with it), there is no
picture: the figure is dropped and its lines stay text. *Origin:* new.
*Why:* a round illustration set into a newsletter's column took in the ten lines beside it
(their box overlaps the drawing's), and the sentence through it was lost from the text. A line of
the next column that only touches a figure line at its edge (a right-to-left table's label
column under it) carries nothing on: any overlap at all let it pull a table's labels out. A bulleted list of
links lost its wrapped lines to the walk and was left a picture of its bullets and
underlines, with a one-word turnover held in it.

**W-2112 A paragraph's line at a figure's edge stays text.** *(New in WP-HV; S16 `edgeText` in
`s16-figure-edges.ts`, run after W-1161.)* A line of a figure leaves it when it carries on a
paragraph beside the figure. Nothing else of the figure stands beyond it on that side. The next
line outside has its size, its left or right edge (or an indent of up to EDGE_INDENT_EM), and
stands the paragraph's own step away (EDGE_PITCH, EDGE_PITCH_TOL; EDGE_PITCH_ALONE with no third
line to compare). The lines outside hold FLOAT_PROSE_MIN_WORDS words. Nothing is drawn between
the two or over the line, but an underline, a ground under the text, or the edge of a drawing
that reaches a third of the line's size into it. The walk goes on through the lines it frees. A
head over its paragraph's first line, larger or bold, goes with it (EDGE_HEAD_STEP), and so does
a line level with a freed one, unless it carries on lines of the figure (a listing's last line). S9
judges verse without the freed lines, so a line that comes back does not make a paragraph a poem. The picture ends before the freed lines; where a shape reaches
past them they are masked out instead (as W-822's). When only text and the grounds, frames,
bullets and underlines of text are left, there is no figure. *Origin:* new.
*Why:* a figure grows over the short lines near it, which are its labels, and the first line of a
narrow column under a wide photo is as short. The text began in the middle of a sentence, and
the line was only pixels at the foot of a picture. A framed box cut into bands at its paragraphs
kept a line or two in each band.
*Could go wrong:* the head row of a table drawn as a picture can stand over text like a
paragraph's line: a row of three pieces or more leaves only when each of them goes on outside. A
line only half in the figure is another column's, and stays with W-821's test. Entries of a chart's
legend stand like a paragraph's lines too: a line whose mark (key) differs in size from the mark
of the lines outside stays. So does the cell of a table whose lower rows are the picture: the
lines outside stand in a row of EDGE_ROW_PIECES or more. So do the titles of panels side by side,
known by the line over both of them that was read as one. A drawing that reaches into a freed
line stays whole and the line is masked out of it; a picture with a photo in it cannot be masked, so
it ends before the line. A head whose first line comes back this way may have one line more than
HEADING_MAX_LINES, so it stays a head. A label set in the page's type,
at its left edge and its line step, right over a paragraph would leave the picture;
it is then read as text.

**W-1778 A ruled table's cell stays in its picture.** *(New in WP-GC; S16 `sideText`,
`inRuledCell`; W-822, W-1162.)* A block of running text beside a drawing is given back to the
text, and cut out of the picture. Not when it stands in a cell of a ruled table: thin rules run
along `CELL_RULE_COVER` of each of its four sides, and those over and under it run on past a side
over other text of the same row. *Why:* a table drawn as a picture, because its cells span rows,
had its fullest cells blanked and their words set loose away from their rows. *Could go wrong:* a
framed panel beside a drawing is no cell, since its frame ends at its own sides; a note on
a chart, with axes and average lines on its four sides, is none either, since its own box stands
clear of them all; two framed panels
drawn as one box with a rule between them would be taken for cells.

**W-1162 A block's next short paragraph is running text too.** *(New in WP-BH; S16 `sideText`;
changes W-822.)* A line of a W-822 block's size at its left edge, under SIDE_TEXT_PARA_GAP × its
size below one of the block's lines, with two words of letters or more, no line between and
nothing drawn over it, joins the block (repeated, so a run of such lines joins). *Origin:* new.
*Why:* a two-line paragraph after a paragraph space was too short to be a block of its own and
stayed in the picture while the paragraph above it became text.

**W-1163 A card holding a picture and running text is a backdrop.** *(New in WP-BH; S16
`textCards`.)* A fill at least 12 B wide, on the page and not the page itself, with an image
on it, and running text of its own on it, is left out of the clusters. The running text is
SIDE_TEXT_MIN_LINES lines or more at TEXT_PANEL_MIN_SIZE × B or more, with
FLOAT_PROSE_MIN_WORDS × 2 words in all, over no image or other piece. Most of those lines (60%)
hold SIDE_TEXT_LINE_WORDS words or more, so a chart's labels are no running text. The card is a
box among the page's text: as many words of running text lie off it as on it (a tint under a
whole article stays a backdrop for W-27 and W-80, as before). Its outline and the thin rules on
it longer than half its side (an edge, a timeline beside its steps) leave the clusters with it.
A card under a chart or drawing with no photo stays a piece: there the chart's titles and
notes on the card were cut into a figure of their own. A card on the card that holds an image
and one line or more of SIDE_TEXT_LINE_WORDS words over no image, in any size (a dark panel
with photos over their small caption, a slide's thumbnail over its title), leaves the clusters
with it: left alone, it and its photos became the new figure, and its crop held that text. A
fill the card lies on is no ink on the card, even when its centre falls on it. *Origin:* new. *Why:* a tinted box with a row of portraits over their quotes, or a photo
beside paragraphs, was one cluster through the card; its picture held the quotes.

*(Changed in WP-FP.)* A titled inset can occupy most of its page.
Allow less text outside the fill when a labelled bar follows the top
edge across its width and at least four lines below it are clear of
graphics, span at least 70% of the inset width and contain seven or
more words each. Exclude the background and bar from the picture
cluster so the embedded images remain separate from the text.

**W-1164 Photos with running text over them are placed without a crop.** *(New in WP-BH; S16
step 2; next to W-868.)* An uncaptioned cluster with images and lines inside it, on a page that
draws its text (not a scan's hidden layer), whose pieces are pictures only (no drawn piece but
thin rules, and fills that frame or hold an image), is not made when W-822 blocks of running
text, found over the pictures as well, hold half its words or more and FLOAT_PROSE_MIN_WORDS × 2
words in all. The text stays text and S16 places the images themselves (W-80), which do not
hold it. A picture with labels on it is not such a photo and stays a figure: SIDE_TEXT_MIN_LINES
lines or more over the pictures, outside the running text, hold under two words each (a map's
step numbers and codes, a chart's panel titles, "no data"), and they are half the lines there
or more. Released, those labels read as a heap of numbers. (Changed in WP-HY.) Nor is it made when
the only lines in it are display type that carries on a title's line above it: a crop held the title's end
as pixels, and its start was text. *Origin:* new. *Why:* a caption block laid over a photo, a quote on a picture banner,
a feature's text over a large photo: the crop could not mask the words out of a photo (it is
written as JPEG), so they were kept as pixels only, or twice.

**W-1165 Two figures meeting at an edge stay apart over text between them.** *(New in WP-BH;
S16 `merge`.)* Two overlapping figure candidates do not merge when two or more prose lines
(body size, FLOAT_PROSE_MIN_WORDS words or more, no row of cells) lie in the box of both and in
neither. *Origin:* new. *Why:* screenshots set corner to corner across a spread overlapped by a
few points; merged, their picture held the columns of text round them.

**W-1180 A control code a simple font names in its /Differences reads as that glyph name.**
*(New in WP-BL; extractor `namedGlyphs`, after reading the items, before W-721; extends W-108.)*
In a simple (not composite) font, a code that pdf.js gives as a control code (U+0000–U+001F or
U+007F–U+009F) is read from the glyph name the font's /Differences give that code, by W-108's
reading of names: the base before the first "." (`three.taboldstyle`, `one.lf`, `quoteright.fr`,
`Q.swash`, `sterling.tab`), a ligature's parts joined at "_" (`f_i`, `f_f_l`), `uniXXXX`. A name
W-108 cannot read (`g123`, `f02a`, `aininitial`) or one that reads as a control code again
leaves the code as it was; printable codes are never touched (pdf.js has read them already), and
composite fonts have no /Differences. A small capital named for a lower-case letter (`.sc`,
`.smcp`: `Oacute.sc`) reads as the lower-case letter, as small-cap text is read; one named for a
capital (`.c2sc`) stays a capital. The standard Latin-1 and WinAnsi names (`sterling`,
`multiply`, `Lslash`, `aacute`, …) join W-108's short glyph list, so their suffixed forms read
too. No per-font lexicon check (W-108's for derived maps) is needed: the name is the font's own
statement of the glyph, and figures, the commonest case, could never pass one. *Origin:* new.
*Why:* pdf.js reads only names in its own list, and a code whose name it does not know comes
through as the code itself. Layout programs give the glyphs they add to a subset (tabular and
old-style figures, ligatures, swash and case alternates) the free codes from 31 down, so a
book's years, page numbers, ISBNs and every "fi" came out as control codes: dropped from the
EPUB, and counted as garble (W-92), so whole books' figures were missing or the book gave up.
*How it could go wrong:* a font whose /Differences name a different glyph from the one drawn;
the name is all the PDF says, and readers that copy text read it the same way. A glyph put at
codes 9 to 13 is still lost: pdf.js gives those as white space, not as the code.

*(Changed in WP-BP.)* Such a glyph whose name pdf.js cannot read is now found by W-1181.

**W-1181 A glyph pdf.js misreads reads as its glyph name, glyph by glyph in its item.**
*(New in WP-BP; extractor `pageGlyphs`, `glyphNameText`, `renameByGlyphs`, before W-142, W-119,
W-760, W-924 and W-881; extends W-1180.)* In a simple font, a glyph whose name the font's
/Differences give is read from that name (as W-1180 reads names) when pdf.js read it wrongly:
(a) the font's ToUnicode sends it to U+FFFD, the producer's "no character", though the name says
which (`bar`, `uni0628`); or (b) pdf.js gave the code itself as the character (a C1 code, a tab,
a carriage return, "Í", "§", a soft hyphen) because it cannot read the name: a suffix after a
dot (`two.oldstyle`, `uni0627.fina`), parts joined by "_", a `uni` name of two or more
characters (`uni06440627`, "لا"). A name pdf.js reads itself, one that reads as white space, a
control code or U+FFFD, or only as another case of the same code, changes nothing. A glyph sent
to U+FFFD whose name's character the same font's other glyphs on the page are read as (alone or
inside theirs, "ำ" holding "า") is left alone: the producer had that character, so this glyph is
a piece or a second form it chose to read as nothing. Composite fonts have no /Differences and
are never touched.
The page's glyphs are taken from the operator list in drawing order with their fonts. Each text
item of a font with such a glyph is matched in that stream, as W-142 matches right-to-left items
(its visual text, all of it in the item's font, no glyph cut at either edge), and rebuilt glyph
by glyph: a named glyph gives its name's text as one unit, the units go back into reading order,
so a multi-letter Arabic name keeps its own letter order and the item takes the direction its new
text reads in. A named glyph pdf.js put no character of in the item (one it read as white space,
or as a soft hyphen, which its text leaves out) is found between the item's glyphs, or just
before them (past white glyphs: the word's start) or just after them (with nothing between),
never across a move of the text position (the glyphs after one start another line or run, and
belong to its items), and takes the place
of the space pdf.js put there, if any; each is read into one item only, the earlier item first.
A space item pdf.js made of a white glyph the item before took is emptied and its width given to
that item, unless a true word space follows, which that item stands for. W-760, W-924 and W-881 read the operator list's glyphs with the same names, so an item
that now starts with a named glyph is still found and moved. W-1180 still reads the control
codes left. The checks' reading of the PDF (`test/checks/pdf.ts`) does the same on pages with a
U+FFFD, control-code or Latin-1 character.
*Origin:* new. *Why:* fonts subset by some producers send real glyphs to U+FFFD or give their
added glyphs (old-style figures, positional Arabic forms and lam-alef ligatures, swash and
titling alternates) codes pdf.js passes on as themselves, so years came out as "§¨¨¤–¯°°§",
names as "Friedl®nder", Arabic as "عىل" for "على" and "الإÄائية", and figures drawn at the codes
of a tab or a soft hyphen were lost ("в 193" for "в 1932"). *How it could go wrong:* a font whose
names do not say what its glyphs draw (the name is all the PDF says, and readers that copy text
read it the same way); an item drawn with glyphs the stream cannot match (it is left as pdf.js
gave it); a white glyph's place taken by pdf.js's own word space.

*(Changed in WP-CH.)* W-1181 also reads a glyph pdf.js gave as a private-use code (U+E000–F8FF,
shown as a box by every reader) when the glyph's name reads as a character outside private use;
a name that reads as private use itself ("uniF644") changes nothing. A name for a mark set on a
space ("space_dotbelowcomb") reads as the mark alone, since the glyph is drawn after the letter
it marks, and the glyph list's combining marks (gravecomb, acutecomb, tildecomb, hookabovecomb,
dotbelowcomb) are read. *Why:* an edition's dot under a doubtful letter, set as such a glyph,
came out as a box after the letter.

**W-2075 A ligature the font's table names wrongly reads as the letters it draws.** *(New in
WP-HP; extractor `glyphNameText` and `src/extract/word-glyphs.ts` `readJoined`; extends W-1181.)*
Two kinds of evidence, both from the font:
(a) The glyph is named as a ligature of "f" (`ff`, `fi`, `f_i`, `ffl`) and the table gives it a
text with no letter or digit in it ("↵", U+0000): the name is right. A letter is not overruled by
a name.
(b) The glyph's outline is a ligature (ff, fi, fl, ffi, ffl, fj, ft, tt, ti, tf) of the same
face's own f, i, l, t and j, and its text is one capital, digit or sign. The outline is laid on a
grid of 0.02 em: as many upright strokes as the ligature has letters, and round each stroke the
shape of its letter (at least 0.87 of the cells agree, one cell of slack); the stem of an "i"
ends under its dot, that of a tall letter goes on. The shape alone is not enough, because "H" or
"U" is close to two "l"s in some faces, so one of these has to hold too: the font gives the same
text to another code, and this one stands after a small letter in more than half its uses ("-"
for "ti" beside the true hyphen, "F" for "tt" beside the true "F"); or the font has no small
letter on the page, every one of its codes (at most 8) is a different ligature by the letters of
a font of the same face, whose name differs only in the subset tag and in "Expert", more than
half of each code's uses stand beside a small letter and one of them stands after one.
*Origin:* new. *Why:* journals keep ligatures in an "expert" font at the codes of V, W, X and Y,
and print "purification" with no table to say so: "puriWcation". *How it could go wrong:* a
page on which such a font draws only the "fl" of "flow" keeps its "X", as nothing on that page
proves the font.

**W-2076 A comma or a letter drawn as a short level bar is a hyphen.** *(New in WP-HP; same
file, `isHyphen`.)* In a font that writes words on the page, a glyph whose text is an ASCII
letter, a digit or a mark at the line's foot or end (, . ; : ! ?) and whose outline is one level bar,
at most 0.45 em long and at least 0.12 em over the baseline, reads as "-". No such character is
drawn that way in any upright face. Where a font draws both a true comma and such a hyphen, every
text item is followed through the page's glyphs (as W-1743 does), so that a cell that holds one of
them alone gets the right one. Glyphs that already read as a hyphen, a dash, a minus or an
overline are not looked at. *Why:* an article's font gave its hyphen the comma's character:
"Bi,LSTM", "decision,making". With the hyphen right, "Figure 4-3 reveals
that ..." matches W-114's caption pattern ("Figure 4" and a mark). So where a line's hyphen was
read this way (`Line.readHyphen`), a line that opens a running sentence (a hyphenated number, then
a small letter, in plain body type, with a sentence's words) is no caption, and a link on
"Figure 4" alone still ends at the hyphen. A file whose hyphens were its own is read as before.

**W-2077 An accent drawn back over the letter before it belongs to that letter.** *(New in
WP-HP; `src/extract/accents.ts`; before W-116 and W-12.)* An accent of its own (¨ ´ ` ˆ ˜ ˇ ˘ ˙ ˚ ¯
˝ ¸ ˛) that starts between 0.15 and 1 em before the end of the letter drawn before it, on its
line or raised for a capital, makes one letter with it when Unicode has that letter ("Scho" + "¨"
is "Schö", and a dotless "ı" counts as "i"). pdf.js starts a new item at the step back and often
takes the way on for a space; the glyph after it starts a new word only when it is a space or
stands 0.16 em or more after the letter's end. One letter alone with its accent, as formulas set
it, stays with W-12. An accent that starts at its letter's end, or before the letter it belongs to,
is W-116's and W-12's as before; W-12 now also takes a cedilla or an ogonek drawn before its
letter, and gives the precomposed letter when there is one. *Why:* "Scho¨ n", "Lo¨ ffler", and,
where the accent was given to the letter after it, "Cramer´s" as "Crameŕs".

**W-2078 A font without a table of characters is read by a sister font of its face.** *(New in
WP-HP; `readUntabled`.)* A font whose codes come as they are, control codes among them
("$O\0NOT" for "Do not"), is read when another font on the page has the same face name (without
the subset tag) and a table, and at least 6 of its glyphs are drawn there point for point the
same, none of them already with the right text. Those glyphs take the other font's text. When
all their ASCII letters stand the same step from their codes, the step reads the other codes too:
the space only for a glyph that draws nothing, and any other character only for one that draws
something. A control code that draws nothing is a space in any case. A step of 32 is the order of the standard strings of the Compact Font Format, which
goes on after "~" with "¡", so quotation marks and bullets are read as well. *Why:* the safety warnings
of a manual were unreadable, and their numbers were lost, while the same face was read right
elsewhere on the page. *How it could go wrong:* with no such sister on the page the font stays
as it was.

**W-2200 A letter wider than its font says keeps its word whole.** *(New in WP-IE;
`src/extract/narrow-letters.ts`; after W-2077, before W-12.)* Some files keep their accented letters
in fonts of their own whose advance widths are too small (278 thousandths for an "á" drawn 440 wide),
and set the next letter where the drawn one ends, by a move or by character spacing. pdf.js reads
that way as a space, between two items or inside one. For each accented letter, and each Latin letter
beyond the plain alphabet ("ß", "ø", "ł"), the outline is read once per font and page: the letter is
narrow when its body, from the baseline to under the accents, ends 0.05 em or more past its advance.
The glyph drawn after a narrow letter goes on in its word when it isn't a space, stands on the same
baseline, and starts within 0.1 em of the drawn end (of the serifs too, for a capital); then the spaces
read between the two are dropped, and the letter's item is widened to the next. An accent or a
stroke that leans over the next letter, as in italics, doesn't count, nor does unseen text, as under a scan, whose outlines mean nothing. A font whose
letters stand in the items in another order than drawn is left as it is. *Why:* "espé cies", "á gua", "aç ão", thousands of times in a book.
*How it could go wrong:* a word space that is only a move, not a glyph, and under 0.1 em wide would close.

**W-281 Hidden lines cut by a hyphen go to the ledger whole.** *(New in WP-K3; extractor,
W-150.)* Consecutive W-133 drops, the first ending in a letter and a hyphen and the next
starting in lowercase, become one ledger entry with the word joined ("differ-" + "ence" →
"difference"). *Why:* the content check reads the page's text with line-end hyphens joined; a
ledger entry per piece left the hidden copy's cut words unexplained.

*(Changed in WP-K4.)* Only the cut word's end moves up ("differ-" + "ence was …" → "difference",
"was …"); the rest of the next line stays its own entry. *Why:* joining whole lines made one
ledger entry of two or three lines of a pasted page's hidden copy, and the drop audit read that as
a paragraph of body text lost at once, though the page's own copy of it was kept.

**W-282 A hidden copy a point off the shown line is still hidden.** *(New in WP-K3; extractor;
changes W-133b's matching.)* A text entry is matched to the drawn runs starting nearest its own
start (within 1 pt); a shown run wins only when it starts within `SAME_POINT` of that nearest
distance. Before, any shown run within about a point and a half kept a hidden one. *Why:* a
pasted page's caption sits under the article's own caption, set a point or less away; its first
line (the same words, cut at another place) was kept and printed the caption's opening twice.
Text drawn twice at one point (a fake-bold overprint, a clipped copy and a shown one) still
shows.

**W-290 A centred item does not continue a flush list.** *(New in WP-F4; S10, W-62…W-64.)*
A list item S9 set centred never joins a list whose first item is set flush, when it is one
line, ends in no sentence stop and starts at least 2 em right of the list's first item; it is
judged on its own (W-64: a centred numbered line is a heading candidate). A full or justified
item (S9 counts a full line as centred) or a short sentence stays in its list. *Why:* a paper's centred section
head ("III. CLASSES AND …") straight under a bullet list read as a Roman-numbered item nested
in the list's last item, deeper by its centring; the contents entry naming it landed on the
list. The items of a list share its left edge; a centred list is still one list.

**W-291 A bracketed number before a head the outline names.** *(New in WP-F4; S14, W-54;
extends WP-F's one-item-list outline candidate.)* A one-item list whose marker is a bracketed
number or letter ("(1)", "2)", "(b)", "(iv)") is an outline heading candidate like one numbered
"4." is, when an outline entry names it (number included in the match score as usual). Without
an outline entry it stays a list. *Why:* papers number subsection heads "(1) Strength of weak
ties" in a face the font name does not call bold; S10 reads the line as a one-item list, and
the outline's entry for it landed on a list.

**W-300 A panel's caption under its picture stays text.** *(New in WP-L; S16, W-114, beside
W-262.)* In a figure region, the bottom row is taken out of the picture when one of its lines
starts with a panel label in brackets ("(a) ", "(iv) ") and has `PANEL_CAPTION_MIN_WORDS` prose
words or more, every other line of the region lies above it, it is set no larger than the body,
and no picture of the page is drawn under it (text on a photo is the photo's). The row is every
line of the region that meets that line's height (its maths pieces, set apart by S3). The
picture then ends above the row, when at least 2 em of it is left. *Why:* a sub-figure's caption
("(a) Joint density … for the first model.") was drawn into the vector figure's picture with the
plot's labels, while its neighbour's caption, beside a raster picture, stayed text: the reader
got one panel's caption as words and the other's only as small pixels, and no reader can search,
reflow or enlarge them. A panel label alone ("(a)" over a plot) is still the picture's.

**W-301 A hidden copy stands for the shown one only while the EPUB keeps it (checker).**
*(New in WP-L; test/checks/checks.ts `checkLost`, W-150, W-133, W-282.)* A W-133 drop of two or
more countable words is a hidden copy of shown text when its words come in order twice in its
page's text layer (lines inside kept pictures aside). Such a drop explains nothing when the
EPUB lacks its words in order on its page (or the page before or after, where floats move) and
the check read the two copies as one (an overprint): the shown copy's words then count as lost.
The other way, any W-133 drop whose words come in order in the EPUB on its page is not audited
(page-1/2 body text, a long drop): its shown copy is kept, so nothing was lost. "In order"
allows `IN_ORDER_GAP` words between two of the drop's words, and a word one side joins and the
other splits ("DNAbinding", "DNA-binding"). *Why:* when a hidden copy was dropped, its words
explained the loss of the shown copy's same words, so a real loss read as explained; and a
pasted page drawn as a figure, its text hidden behind the article's own, was flagged as body
text lost from page 2 though the article's text was all in the EPUB.

**W-302 A display row keeps its far pieces.** *(New in WP-L; S16 `equations`, W-92, after
W-270's frame change.)* While a display grows over the pieces its ink touches, a piece set on
the baseline of one of its body-size rows (within `ROW_MATE_BASELINE_EM` of the size) and inside
its width give or take an em is drawn with it too, however far along the row it sits, unless it
is text (prose words, a prose row, closing punctuation) or an equation number. *Why:* a long
row's last term (a few ems after the term before it, its brackets hanging on a baseline of their
own) stayed a text line inside the picture's crop; the picture showed it and the text repeated
it, and the bleed check flagged it. W-270 made the display a picture at all; before, all of it
was text.

**W-310 A one-off Artifact line is held anywhere on the page, in any size.** *(New in WP-M; S5,
widening W-200 beside W-191.)* An Artifact line inside the page's middle (not the outer
`ARTIFACT_EDGE_SHARE`), printed on fewer than `RUNNING_HEAD_MIN_REPEAT` pages and under
`WATERMARK_MIN_FRACTION` of them (W-191's test), with `ONE_OFF_MIN_WORDS` words of two letters or
more, is held as W-05's Artifact sentences are, whatever its size: furniture through S16's float
search (a picture that takes it keeps it), given back as text in place when no picture took it.
The lines of its Artifact stack (same size to the half point, at the scaled line pitch, overlapping
across, W-05's `artifactStacks`) that are as rare and have a letter go with it (a note's second
line, "Civic Space"). Lines at the edge keep W-200's test (printed on no other page). *Origin:*
new. *Why:* furniture is what repeats. Reports from NGO and statistics publishers mark
footnotes and a chart's "Source: …" note as Artifact in 7–8 pt type; W-191 held only body-size
lines, so W-05 dropped them and the drop audit flagged them as one-off furniture. A chart's tick
labels ("20 to 24", years) have under `ONE_OFF_MIN_WORDS` words and stay furniture; a notice
printed on most pages repeats and stays furniture.

**W-311 A head beside a sequenced folio is a running head by its pattern.** *(New in WP-M; S5,
W-18's folio row, and the drop audit.)* When W-18's folio-row test (a bare number at one end of
an edge row, a short title beside it, in a size other than the body's) finds a folio that W-18's
page-number sequence already took, the title is tagged `running-head` with rule W-311 instead of
W-18. The tagging is unchanged; the rule id tells the drop ledger the head repeats by its pattern
(the folio's slot on every page) though its text, the page's section, prints once. The drop audit
(`checkLost` in test/checks/checks.ts) does not flag a W-311 drop as "furniture printed on one page
only". A folio row whose number is in no sequence (a page cut out alone) stays W-18 and stays
audited. *Origin:* new. *Why:* a LaTeX manual with wide margins sets "OPTIONS : Character
protrusion" beside each page's folio, a head that changes every page; its heads sat below the
ledger's edge band, and the audit called them lost content.

**W-320 A column that holds columns of its own is read with them.** *(New in WP-O; S6
`orderRegions`.)* After a page with gutters is split into regions, each column region with at
least `NESTED_MIN_ROWS` × `COLUMN_MIN_ROWS` lines is ordered again on its own lines: its own
gutters and strips, under the same W-23/W-24 tests (no book grid: the inner gutters are not on
it). A region that finds columns is replaced by its own regions, in their reading order, inside
the page's band (numbered on as further columns of that band). Inside such a column, strips next
to each other that part at the same gutters are joined into one run of columns before they are
read, so the inner columns read top to bottom, not strip by strip. *Origin:* new. *Why:* report
first pages and magazine spreads set a full-height side column (key points, a first column of
text) beside a two-column article under a full-width title and deck, or a two-column article
over a full-width biography box. The side column bridges every blank row, so W-23's strips never
set apart the rows with the inner gutter; the inner columns, on shared baselines, came out woven
row by row (35 broken joins on one page). Rows the inner columns share a baseline on were also
built by S3 as one wide line, which split the column into strips at each such row.

**W-321 A gap is measured by its own width, not its 1 pt cells.** *(New in WP-O; S6
`findGutters`, `realGap`.)* W-23 finds gaps on a 1 pt grid of covered cells; a span that ends
or starts inside a cell covers all of it, so a gap counted in cells is up to 2 pt short. The gap's
width tested against `minEm` (and against `COLUMN_MIN_GUTTER_EM` for "wide") is now measured from
the last span end before its first cell to the first span start at its end cell, for a clean gap
only (one no row runs into; a gap that W-23's crossing allowance lets rows into keeps its cell
count, since those rows' ends are no column edge). *Origin:* new.
*Why:* two justified 9.5 pt measures 8 pt apart (0.84 em, over W-117's 0.8 em) counted 7 cells
(0.74 em), so a two-column book page read row by row across both columns.

**W-340 A scan inserted among born-digital pages is a picture, not a scanned book.** *(New in
WP-P; S4, W-91, and the pass before S5.)* A scanned page (W-01: image-only with no drawn text, or
scanned with an OCR layer) whose nearest text-bearing pages on both sides (blank pages skipped) are
text pages that draw their text is not counted towards W-91's `SCAN_PAGE_MAX_FRACTION`
(`insertedScans`). When the book is rebuilt, such a scanned-with-OCR page becomes an image-only
page: its invisible OCR lines go to the drop ledger (kind `picture-text`, whole page) and W-80
keeps its picture as a full-page figure. A scan at the document's first or last page, or beside
pages whose text is not drawn (or whose paint the extractor does not report), still counts.
*Origin:* new. *Why:* a four-page journal article with one page of tweet screenshots (a full-page
picture with an OCR layer) was one scanned page in four, over the 20 % limit, and the whole
article was given up as a scan. Kept as text, the OCR layer came out letter-spaced; the picture
shows it as printed. A scanned book with born-digital front matter has its scans side by side, so
none of them is inserted.

**W-341 A label heading takes its title from the block below.** *(New in WP-P; S14, W-54 with
W-44.)* When an outline entry lands on, or matches, a heading that is a lone label ("1", "PART
I") and the entry's title is that label followed by more words ("1 · Introduction: …"), the
block right below the label on the same page joins the heading as its title (the label stays the
heading's label) if it is a verse block, a paragraph or an unlabelled heading of at most
`HEADING_MAX_WORDS` words whose text matches the rest of the entry's title at
`OUTLINE_TITLE_MATCH` (W-54's score, which also takes the title with its spaces and punctuation
taken out, so "INFRA STRUCTURES" matches "Infrastructures"). Otherwise nothing changes.
*Origin:* new. *Why:* press books set a chapter's number large on a line of its own and the title
below it in short capital lines; S9 made the title a verse block and W-44 (heading + heading)
did not apply, so the contents entry landed on "1" and the chapter's title read as a poem.

*(Changed in WP-AL.)* Bylines between the label and its title are skipped and kept after the
heading, a label S10 paired with its byline is split, and the title may span up to three blocks
(W-770).

**Checker: a page bookmark is not judged by nav-on-heading.** *(New in WP-P; test/checks
`namesPage`.)* A contents entry that lands on a converter block (`p12-b1`, PDF page 12) where no
heading is, and none of whose words of three letters or more is printed on that PDF page (case and
accents aside), names the page ("Colophon", "Impressum", "Back cover", "Slide Number 3"), not a
heading on it, and is not reported. An entry with any of its words on the page is still judged.
*Why:* university presses bookmark the title page, colophon and back cover by role; there is no
printed heading for the entry to land on, and the converter rightly points it at the page's start.

**W-360 A contents block that shares its page takes only its own lines.** *(New in WP-Q2; S16
`findContentsPages`/`contentsLines`/`contentsRows`, S10 `contentsOtherText`, index.ts.)* On a
contents page with a printed title ("Contents"), the contents block runs from the title down to
the last entry row. Text wholly above the title or below the last entry, and a column beside the
block with no entry and no title whose rows are mostly prose (three rows or more, most of
`CONTENTS_PROSE_WORDS` words or more), is not the block's: S10 types those paragraphs as normal
text (not as entries), and S16 removes only the blocks made wholly of the block's lines,
inserting the linked contents after the page's text that starts above it. The drop ledger
records only the block's lines. If a block on the page still mixes the contents' lines with
other text (S10 did not split them), the whole page is the block, as before. Inside the block, a
gap no line crosses splits it into columns, read left to right, when each side holds
`CONTENTS_COLUMN_MIN_ENTRIES` entries of its own; a number column after a tab has none, so it
stays with its titles. With no title the whole page is the block, as before.
*Origin:* new. *Why:* newsletters print the editorial in two columns and the contents under it
on the same page. The page had a "Contents" title and entries, so the whole page was rebuilt row
by row as contents: the editorial's two columns came out woven line by line (60 lines out of
order on one page), and the contents' own two columns were woven too ("News dynamical core").

**W-361 Gridlines with a data line are a chart, not a table.** *(New in WP-Q2; S16
`ruleStacks`, `chartLines`.)* An uncaptioned stack of level rules that W-114 would guess to be a
table is not one when a drawn data line lies among them: a stroked, unfilled path that is
neither a level nor an upright rule, at least `CHART_LINE_MIN_EM` wide and as tall as the
stack's smallest rule gap, whose top and bottom do not both sit on the stack's rules (within
`RULE_ON_TOL_PT`; that is a cell's or the table's frame). The graphics clusters then take each
chart as a figure, and W-114's label growth takes its tick labels, legend and title into the
picture. *Origin:* new. *Why:* bank bulletins draw line charts with full-width gridlines, two
charts stacked in a side column. The gridlines of both stacked into one guessed "table" that took
only the year row and legend; the y-axis tick numbers stayed text between the prose lines of the
next column, read as "lines out of order", and the column's text broke around them.

**W-362 A contents word in small type is a label, not a contents title.** *(New in WP-Q2; S10
`isContentsTitlePara`, S16 `findContentsPages`.)* A paragraph (S10) or row (S16) that reads as a
contents title ("Contents", "Indice", "Sommaire") titles a contents page only when it is set at
0.95 × the body size or larger (S16, which has no book statistics: the page's median line
size). *Origin:* new. *Why:* "Indice" is also a chart's unit label (an index number) in French,
Italian and Spanish, set in small type over the axis. S10 took every page with such a chart for
a titled contents page: the section heading beside the chart came out as a list in a
"Contents" box, and each chart's labels as entries.

**W-380 A piece cut from a line takes its own size.** *(New in WP-R2; S6 `subLine`, W-170
`piece`, `pieceMetrics` in s6-boxes.ts.)* S3 can build one line from two streams on a shared
baseline (a 13 pt pull quote in the margin beside 9 pt text). The line takes the size of the
stream with more letters; when S6 cut it at a gutter or a box's edge, both pieces kept that size.
A piece whose own size (the size carrying most of its letters, to 0.25 pt) differs from its
line's by more than `PIECE_SIZE_DIFF` now takes that size, and the baseline carrying most of its
letters in that size. *Origin:* new. *Why:* in a magazine with a pull-quote margin column, every
body line that shared a row with the quote read as a 13 pt line: S9 broke its paragraph there
(a size change) and the sentence split; W-84 gave up on the magazine.

**W-381 A pull quote in display type, with the text wrapped round it, is read as a box.**
*(New in WP-R2; S6 `withSideBoxes`, `pullQuotes` in s6-boxes.ts, on W-170.)* A stack of at least
`PULL_MIN_LINES` lines (and `PULL_MIN_WORDS` words) in type at least `PULL_MIN_SIZE` × the page's
median size, each within `PULL_MAX_STEP` × its size below the one before, overlapping it across,
in sizes within 15 %, is a pull quote when page text sits beside it on its rows (wholly left or
right of it) and the text beside it runs on over the quote's width just above or below it
(within `PULL_WRAP_EM` em plus the quote's height): the column is set narrower beside the quote.
Lines in boxes W-170 already took are left out; on a line S3 built across the quote and the text,
only the display-size runs are the quote's. The quote is read as a W-170 side box: taken out
before S6 looks for gutters, read on its own, and put in at a paragraph break of the region
beside it. Not inside a nested column (W-320). A heading in one column of two has the other
column beside it, but the text above and below it is its own column's and never reaches the
column beside it, so it stays in place. *Origin:* new. *Why:* magazines and policy briefs set a
pull quote across the gutter of two columns, or into one column with the text indented beside
it. Read by rows, each quote line was a band that cut both columns line by line (a brief of six
pages had 9 split sentences in 46 paragraphs and was given up), or each quote line was joined to
the body line on its baseline.

**W-382 A big label over a line of words is a line above it.** *(New in WP-R2; S6 `joinRows`,
`stacked`.)* In a row group, a line at least `BIG_LABEL_RATIO` × the size of a line of words it
overlaps across by over half the narrower one's width, on a baseline more than half that line's
size higher, is stacked over it (read by baseline), not a piece of its row read by x. *Origin:*
new. *Why:* a timeline sets each year in 40 pt over its 8.5 pt entry; the year's tall box reaches
into the entry's first row, and read by x it came after that first line, between two lines of
one sentence. A drop cap hangs below its first line, a superscript is smaller.

**W-383 A ragged-left block set flush right wraps.** *(New in WP-R2; S9 `segmentEnd`,
`flushRightWrap`.)* In a region that is not justified, L2 goes on L1's paragraph when both end at
the same right edge (`SAME_LEFT_TOL`), neither is a list item, L1 ends no sentence and L1 starts in
from the region's left; the block's longest line may start at the region's left when the line
before it in the segment is ragged, flush right and ends no sentence too. *Origin:* new. *Why:*
a timeline set flush right beside its pictures varies its left edge on every line, so each new
left began a paragraph (W-36 h), and its sentences split two lines at a time (16 of the 21 split
sentences that made W-84 give up on a 24-page magazine).

**W-384 A grid gutter inside one of the page's columns moves to the page's own gap.** *(New in
WP-R2; S6 `fitGrid`, `movedGutter`.)* Before W-117 fits the book's grid gutters to a page, a
grid gutter that lines narrower than `GRID_PAGE_WIDE` of the text cross in more than
`COLUMN_CROSS_FACTOR` of the rows is tested: when at least `COLUMN_MIN_ROWS` of those lines end
within `FLUSH_TOL_EM` of one x past it (or start at one x before it), each with a line on its
baseline beyond that x by `COLUMN_NARROW_GUTTER_EM` or more, and no such line runs into the gap
between the first and last of them, the gutter is that gap, provided it is crossed in no more
than `COLUMN_CROSS_FACTOR` of the rows. One gap taking several grid gutters is one gutter.
*Origin:* new. *Why:* a magazine whose other pages set three or four columns has grid gutters
inside the two wider columns of a feature's first page. The page's own gap (1.6 em) was missed
because its title and intro cross it, and the grid gutter cut the left column's lines, so the
two columns were read row by row (8 lines out of order on one page).

**W-385 A short column standing in a gap splits it in two.** *(New in WP-R2; S6 `findGutters`,
`shortColumn`.)* A gap found between columns that wholly holds lines in at least
`COLUMN_MIN_ROWS` rows at `COLUMN_MIN_CHARS_PER_ROW` characters a row, clear of both its edges by
`COLUMN_NARROW_GUTTER_EM`, is two gutters, one each side of those lines (each then tightened as
before). *Origin:* new. *Why:* three columns above a figure two columns wide, the third running
on: the middle column's six rows were too few to cover the gap between the first and third, so
the gap was one gutter through the middle column, which then read line by line between the other
two (13 lines out of order on one page of a newsletter that W-84 no longer stopped).

**W-420** *(Withdrawn in WP-T before it merged: a span across the whole gap leaving it clean
split code from its comments in two columns; W-421 and W-423 cover the cases it was for.)*

**W-421 Two close justified columns are measured by the gap most rows leave.** *(New in WP-T;
S6 `findGutters`, `rowGap`.)* For W-23's flush test only, a gap narrower than its `minEm` by
its cells is measured again as the median blank width the rows leave at it (from the last run
end before its middle to the first run start after it, over the rows with text on both sides
and no run across the middle, at least `COLUMN_MIN_ROWS` of them). The flush test then decides
as before (both sides meet the gap flush in `FLUSH_SHARE` of the rows). *Origin:* new. *Why:*
a magazine sets two justified 9.5 pt columns 8 pt apart inside a page column; a few loose lines
run 1 pt further, so the gap counted 7 cells (0.74 em) and was missed. S3 had built each row as
one line across both, and the two columns were read row by row (58 lines out of order on one
page).
*(Changed in WP-X, W-482.)* Only rows whose words meet the gap on both sides count.

**W-422 A title in pieces spans the gutter as a whole.** *(New in WP-T; S6 `regionsFor`,
`spanChains`.)* When a piece of a row spans a gutter, the other pieces on its row in display
type (`SPAN_CHAIN_SIZE` × the page's median size or more, within 15 % of its size) that reach
within `SPAN_CHAIN_GAP` × their size of it, or of a piece already taken, span too. *Origin:* new.
*Why:* a kerned or letter-spaced title comes out of S3 as one line per few letters. Only the
piece over the gutter spanned; the pieces left of it went to the left column and those right of
it to the right column, so the title was read in two halves round the band ("MUSIKALISCH" … ",
ABE" … "r").

**W-423 A block that the page's gutters cut keeps its own.** *(New in WP-T; S6 `orderFlat`.)*
(Changes the WP-C rule that the blocks other than a finer one keep the page's gutters.) A block
(`splitStrips`) whose rows run through the page's gutters in more than `COLUMN_CROSS_FACTOR` of
its rows, and that finds gutters of its own, is read with its own. *Origin:* new. *Why:* two
columns of prose over three columns of references or image sources: the page's gutters were the
references' (or the grid's), the prose block found its own gap but kept the page's, and every
prose line crossed a gutter, so the two columns were read row by row (44 lines out of order on
one page of a book; a magazine's editorial beside its impressum).

**W-424 An inset in another size, set into the middle of the text, is read as a box.** *(New in
WP-T; S6 `pullQuotes`, `inset` in s6-boxes.ts, on W-381.)* W-381 takes a pull quote only in
display type. A stack of lines in type more than `SAME_SIZE_TOL` off the body size (a quote a
little larger, a summary a little smaller) is taken too when it is set into the middle of the
text: page text beside it on both sides on its rows, W-381's wrap test, and a run of body-size
text within W-381's reach above or below it that runs over both the inset and a line beside it
(runs, not lines: S3 builds one line across two columns that share baselines). Display and
other-size lines never share a stack, so W-381's quotes are found as before. Such an inset's
paragraphs are one stack when no body text lies between them (they overlap by half their
width and are within 15 % in size), and it takes in whole lines within its width (0.5 em of
slack) just above or below it, up to `PULL_MAX_STEP` × their size away (its title, a byline).
Its runs are cut from the rows S3 built, and it is read on its own like any side box (W-170).
A line whose other-size runs have body text between them (`inline`: line numbers, subscripts
and symbols inside the text of an algorithm or a formula) gives it no line: an inset's line
that shares a row with the column has its runs together at one end.
*Origin:* new. *Why:* a magazine sets a quote in 11.5 pt (body 9.5 pt) between two columns that
wrap round it, and S3 built each row as one line across the columns and the quote; the page
read row by row and no gutter was found (35 lines out of order). Another sets a summary in
8.8 pt (body 9.6 pt) with a title in body size into the middle of two columns.

**W-400 A leader-dot page in alphabetical order is an index, not contents.** *(New in WP-S2; S10
`isLeaderIndexPage`, S16 `alphabeticalIndex`.)* A page in the back third of the book
(`INDEX_BACK_SHARE`) with no contents title, whose contents-entry lines (W-66) give at least
`INDEX_ALPHA_MIN_ENTRIES` main entries (those set at the column's least indent, to one size) per
the page, and whose consecutive main entries' first letters do not go back in at least
`INDEX_ALPHA_SHARE` of pairs, is an index page (W-67), in S10 and S16 alike. Its lines lose their
dot leaders (", " stands in their place); the dots count as removed on purpose for W-83.
*Origin:* new. *Why:* manuals set their index with leader dots like a contents page, so the whole
index was dropped as an unlinkable contents page (thousands of words in a manual).

**W-401 A contents page that matches too few headings is kept.** *(New in WP-S2; S16
`linkContents`.)* See W-77's note. *Origin:* new. *Why:* a thesis whose headings were found only
in part lost its whole printed contents (1,300 words); kept as a list it costs nothing.
*(Changed in WP-X, W-480.)* Not when the page is no contents page after all (no title, nothing
matched or linked) or the run is most of the book: its text then stays as it is.

**W-402 A repeated line in the text flow is no watermark.** *(New in WP-S2; S5 `inTextFlow`.)*
See W-22's note. *Origin:* new. *Why:* a fact-sheet series opened each sheet with the same
paragraph, and a report printed the same figure source and note lines under many charts; all were
removed as watermarks (hundreds of words).

**W-403 A sentence beside a folio is no running title.** *(New in WP-S2; S5 `noteLike`.)* W-18's
folio row is not taken when a piece beside the number holds a web address, or has at least
`NOTE_MIN_WORDS` words and ends in a full stop after a word: it is a footnote or body line on the
folio's row. *Origin:* new. *Why:* a working paper's footnote with a link, on the page number's
row, was removed as the page's running title.

**W-440 An outline of the PDF's links is no contents.** *(New in WP-U; S14 `junkFree`.)* An
outline entry titled with a web or mail address ("https://…", "www.…", "name@host.org") names no
section and is left out like W-159's junk, its children moving up. When such addresses make at
least `OUTLINE_MIN_ENTRIES` entries and `LINK_LAYER_SHARE` of all entries, the whole outline is
the PDF's links made into bookmarks (Acrobat's structure bookmarks over every Link element: note
numbers, "Section 4", "Figure 3", the contents page's lines with their dot leaders) and goes
whole, as W-159's tag tree does; the headings come from style (W-56). *Origin:* new. *Why:* a
guide's outline held 350 such entries and no section: its contents linked note numbers and
addresses to the first heading, and 290 entries landed off a heading.

**W-441 A head under a boxed figure is not its label.** *(New in WP-U; S16 `growOverLabels`.)*
A figure's box does not grow over a line in heading type (`HEADING_SIZE_RATIO` × the body or
more, or all bold at body size) with a line of prose under it, within two line pitches and at
its left edge: the line titles that prose. A display line the figure already holds just above
it, at the same left, keeps it with the figure (a two-line title set over a photo). *Origin:* new. *Why:* a word processor's shaded
callouts took the next section's head ("Purpose", "Supply Chain Defined") into their picture,
and the contents entry landed on the paragraph after it.

**W-442 A glued note reference is not part of a bookmark's title.** *(New in WP-U; S14
`cleanNavLabel`.)* A note's number and an "F" glued to the last word of an outline title
("Community Lifelines4F") are cut off: a word processor names the note field there, and its
number can be one off the printed mark. *Origin:* new. *Why:* such entries matched no heading
and their heads stayed paragraphs.

**W-443 A first letter drawn on its own rejoins its word.** *(New in WP-U; S3
`attachDropcaps`.)* A drop-cap candidate (W-107) that is no initial (no larger than the line)
goes back onto the line on its baseline, in its size, that starts at its right edge, instead of
becoming a line of its own. *Origin:* new. *Why:* a tagged manual drew each chapter title's
first letter in its own marked content ("K" + "iCad Dateien und Ordner"), and the title came out
as a one-letter paragraph and a heading without its first letter.
*(Changed in WP-X, W-481.)* Not a maths letter, and only onto a line that goes on with a letter
on the letter's baseline (a subscript is no rest of a word).

**W-444 A head between two ruled tables splits their rule stack.** *(New in WP-U; S16
`ruleStacks`.)* As prose does (W-114), a line in heading type (`HEADING_SIZE_RATIO` × the body
or more) alone on its row, set flush with the rules' left edge (within its size), between two
rules of one width ends the stack there; a centred title between rules is as often the table's own. *Origin:* new.
*Why:* a manual's two file tables, one under each section head, became one table with the
second head inside it.

**W-445 An outline entry may name a head without its subtitle.** *(New in WP-U; S14
`similarity`.)* A candidate's text before its first colon (after its section number) is also
matched against the entry: "Exemplo empírico" names "2.3 Exemplo empírico: enquadramentos
variáveis …". *Origin:* new. *Why:* a book's outline gave its long two-line heads by their short
part, and they stayed paragraphs.

*(Changed in WP-W2.)* Only for a head-sized candidate (W-467).

**W-446 Bilingual and author-titled entries.** *(New in WP-U; S14 `similarity`.)* An entry
"Editions / Edições" also matches either side alone, and an entry "Author Name: Title of the
Book" also matches its part after the colon when that part has two words or more and the first
part reads as a name (two to four capitalised words), not as the title's own first half. *Origin:* new. *Why:* an edited volume's outline named chapters by
author and title and its front matter in two languages; the pages print one.

**W-447 A run-in head before a quotation.** *(New in WP-U; S14 `leadingTitle`.)* W-54's
unnumbered run-in head the outline names word for word may be followed by an opening quotation
mark and a capital, as well as by a capital ("SHARED PROCESS «The new building …»"). *Origin:*
new. *Why:* a magazine's run-in section heads, where the paragraph opened with a quote, stayed
inside their paragraphs and the contents entry landed off a heading.

**W-460 A column's measure is where most lines end, hanging punctuation allowed.** *(New in
WP-W2; S9 `measureEdge`, `reachesEdge`, used by `regionFrame`, `wrapRights`, `isVerse`.)* A
line reaches an edge when its right lies within the tolerance of it, or its right less the
width of its trailing hyphens, stops, commas, colons, quotes and closing brackets does (optical
margin alignment sets them past the measure). The measure is the edge the most lines reach.
When half the region's lines or more reach it, it is the region's right edge (W-31's percentile
and the page-margin floor give way); with at least `WRAP_RUN_MIN` lines reaching it, a
percentile that falls between the measure and its hanging ends snaps to the measure. W-37's
both-edges test and W-34's wrap runs (lines reaching a shared edge, so a run beside a figure
keeps its own narrower measure) use the same test, and W-38's flush count is the measure's
count when two lines or more ending in a letter mark the edge (a stanza whose lines end in
commas and stops a few points apart lies within a hang of itself by chance); otherwise W-38
keeps its strict count. *Origin:* new. *Why:* in justified magazine columns a caption or inset beside the
column's foot set the percentile, hanging hyphens pushed lines about 2.5 pt past a 1.5 pt
tolerance, and columns that wrap round a figure changed width part-way: each made prose read
as ragged and S9 set it as verse, one line per row.
*(Changed in WP-AE.)* A measure that `WRAP_RUN_MIN` lines of the column's own left run past is
a wrap beside a figure, not the region's edge (W-621).

**W-461 Verse breaks no word.** *(New in WP-W2; S9 `isVerse`, `brokenWord`.)* A segment with a
line ending in a letter and a hyphen whose next line starts in lowercase is prose: a poet's
line does not end mid-word. *Origin:* new. *Why:* justified columns that W-38 still took for
verse carried hyphenated words across their "verse" lines.

**W-462 An outline entry naming a merged file is no contents entry.** *(New in WP-W2; S14
`FILE_ENTRY`, `junkFree`.)* W-159's file-name test takes names up to 255 characters (a file
name's own limit), and a title equal to another entry's file name less its extension is a file
name too. *Origin:* new. *Why:* a guide merged from other PDFs kept their long file names
("… 03152021 04-02-2021.pdf", and the same without ".pdf") as its whole contents.

**W-463 An ornament after a label is no part of it.** *(New in WP-W2; S14 `isLabel`.)* Trailing
symbols (dingbats, private-use glyphs and U+FFFD, a glyph that had no Unicode) are dropped
before the label test, so "SECTION I ❦" is a label and W-341 joins the title set under it.
*Origin:* new. *Why:* a book's part openers ended in an ornament glyph; the contents entry
landed on the label alone.

**W-464 A short verse block may be the head an outline names.** *(New in WP-W2; S14
`candidateOf`.)* A verse block (W-38) of at most `HEADING_MAX_WORDS` words, its rows joined by
spaces, is a heading candidate for an outline entry, as paragraphs are. Longer verse stays out.
*Origin:* new. *Why:* titles over three or four lines in capitals at near body size (and run-in
section heads set ragged in a column) came out of S9 as verse, so the outline's entries skipped
them and landed on the page's first block, often a chart label.

**W-465 A label extension after a section number.** *(New in WP-W2; S14 `extendedTitle`.)*
W-54's label extension (the contents entry takes the head's full wording when the outline gives
its first part) also applies when the head opens with a section number the entry leaves out:
"Exemplo empírico" for "2.3 Exemplo empírico: enquadramentos …" labels the entry with the head.
The whole head is tried first, so a glossary's letter bookmark "C" still takes "C Common Gateway
Interface" when the letter reads as a section number. *Origin:* new. *Why:* with W-445 such entries matched their heads but kept the short label.

**W-466 An aside rejoins only body text around it.** *(New in WP-W2; S10 `asides`.)* W-27's
rejoin of the paragraph an aside interrupts takes the block after the aside only when that
block has a run in the body's family: a line in the inset's own face (a block quotation's
"(Author 2002, 141)") is not the paragraph's second half. *Origin:* new. *Why:* once W-461 read
a ragged block quotation in another face as prose, W-27 took it for an aside and glued its
citation line onto the sentence that introduced it.

**W-467 A run-in head is no colon head.** *(New in WP-W2; S14 `similarity`; changes W-445.)*
W-445's match on a candidate's part before its first colon applies only to a head-sized text
(HEADING_MAX_WORDS words or fewer). A paragraph that opens "Purpose: The survey measured …"
under an entry "Purpose:" is a run-in head, which W-54 cuts off; it is not the heading whole.
*Origin:* new. *Why:* with W-445 the structured abstracts of journal papers ("Purpose:",
"Methods:", "Conclusions:") came out as headings three lines long.

**W-450 Pages kept as pictures of the page.** *(New in WP-V; S4 `triageBook`, S16
`s16-page-pictures.ts`, S17 `scrambledPages`, `convertPdf`.)* When the damage that would give a
book up sits on a minority of its pages, those pages are kept as pictures of the page and the
rest converts as text. A pictured page is one full-page figure (its own spine file, as W-114's
full-page figures) cut to everything the page draws apart from its running head and page number,
padded by `PAGE_PICTURE_PAD_PT`, drawn as JPEG at the photo scale. Its body lines become the
picture's (`furniture: "float"`), as any float's lines do, so none is dropped silently: the alt
text says "Page *n* of the original, kept as a picture: *why*", the report lists the pages
(`details.pages.pictured`, with the rule) and each one gets a `page-picture` warning
(`page-picture-missing` if it could not be drawn). Two causes:
- **a wrong text layer (W-121, W-92 garble):** when the book would give up on W-121 or W-92's
  garble or letter test, S4 tests each page alone (`pageTextBroken`: garble over
  `GARBLE_MAX_FRACTION`, zero-width letters over `ZERO_WIDTH_LETTERS_PER_1K`, broken vowel signs
  over `BROKEN_MATRA_PER_1K`, a legacy Latin font in a non-Latin book; no minimum count, and not
  the letter share, which a page of tables or figures fails). If fewer than
  `PICTURED_PAGES_MAX_FRACTION` of the pages with text fail and the rest passes the book-level
  tests, those pages are pictured. With no renderer the book gives up as before.
- **pages read out of order (W-84):** S17 counts, per page, W-84's follow-on pairs between two
  lines of prose (`PROSE_LINE_WORDS` words or more each, outside notes) and those the book does
  not read on (b's first run in the book is not right after a's last, notes left out, whatever
  order each line drew its runs in). A note placed after its paragraph breaks the pairs at its
  edges; a page with many notes is not scrambled.
  A page is scrambled when at least `ORDER_PAGE_MIN_BROKEN` of them are broken and they are over
  `ORDER_PAGE_SCRAMBLED_FRACTION` of its prose pairs. In a book W-84 gives up on, where the
  alternative is the whole book as the PDF, a page with `ORDER_PAGE_SERIOUS_BROKEN` broken prose
  pairs is scrambled whatever their share. If there are any, fewer than
  `PICTURED_PAGES_MAX_FRACTION` of the pages with text together with the pages already pictured,
  and the first pass ran within its time budget, the book is converted a second time with those
  pages pictured from the start (a page's order is known only after S9–S12). The second pass has
  a time budget of its own; if it times out or fails, the first pass's result stands.
A pictured page counts for the checks as any float picture: its text is the picture's
(word-order and text-missing skip it, content-lost counts it kept, W-83 counts it removed on
purpose). *Origin:* new. *Why:* a 112-page report gave up whole (W-121, 25 zero-width letters per
1,000, limit 20) because 24 pages of its Arabic part carried a broken text layer; the other 88
measured 0. Among the books that gave up on W-121 or W-92 on the open sets, the pages that fail
alone are 21% of one book and 76% or more of every other (most 85–100%): a whole-book problem
there. A magazine passed W-84 at the book level while four of its pages wove two columns line by
line. Over the dev and wide sets (914 books, 65,874 pages), W-84's own pair count (all lines, the
strict run test) did not tell scrambled pages apart: of the pages over a fifth broken, most were
maths and table pieces the judge reads no words in. Counting prose pairs only, the pages with 10
or more broken pairs over a tenth of the page were 60 (in 26 books); of the 49 in books with an
EPUB, the judge calls 45 seriously out of order, 1 slightly and 3 clean (at 8 pairs: 88 pages,
71 serious, 4 clean; at 9: 61, 55, 3). Notes are left out of the runs: a note placed after its
paragraph is no scrambled page. No book came near half its pages. In the first wide run
a magazine W-84 had given up on came out with its four worst pages pictured and one page at 9
broken pairs (under a tenth of its 96) left woven: the judge still called it out of order. Where
the book would give up, picturing every page at the judge's own line costs nothing.

*(Changed in WP-BK.)* The test of the pages left over keeps W-92's letter share over all their
characters, with no allowance for digits and dot leaders. *Why:* in a book whose fonts are wrong
on some pages, a short share of letters on the rest is more likely the same fonts' debris (a
legacy encoding of a statistics book) than a table of numbers.

**W-1570 Plot markers inside figures.** *(New in WP-EL. S16 `onlyPlotMarkers`.)*
When W-121 would picture a minority of pages solely because letters have no advance,
a page with a drawing waits for W-114. Each suspect run must be a single letter assigned
to a captioned figure and wholly within its rendered crop. The total must match S1's
count exactly. Prose outside the figures must retain at least `BROKEN_MIN_CHARS` letters
and pass the other page-level text tests. The book-level limits, the renderer requirement
and W-84's second pass still apply. *Why* A plot can place a letter separately at each
point. Counting those markers as broken prose costs all the readable paragraphs on that
page. *Risk* A stray marker or a missing run could conceal real damage. Either keeps the
original page as a picture, as do suspect captions and table cells.

**W-480 No contents page after all.** *(New in WP-X; S16 `linkContents`, `convertPdf`;
changes W-401.)* A run of pages W-77 takes for contents is left as the text it is (its blocks
stay where they were, numbers and all; nothing dropped, no contents block) when:
- it has no contents title, none of its entries finds a heading and none carries a PDF link:
  nothing says it lists the book; or
- it covers over `CONTENTS_MOST_SHARE` of the book's pages with text, at least
  `CONTENTS_MOST_PAGES_MIN` of them, and fewer than `CONTENTS_MATCH_MIN` of its entries match:
  the list is the book (a catalogue, an index of a magazine's volumes), not its contents.
*Origin:* new. *Why:* W-401 kept every unmatched contents page as a contents block, which shows
no page numbers. A tax form's numbered lines with dot leaders ("12 Section 179 expense
deduction . . . 12") became a "Contents" list without the form's line numbers and amounts boxes
(8% of its words missing); before W-401 the page was dropped and the form kept as the PDF. An
18-page index of a magazine's projects (title, volume, issue, page in two columns) was one
contents run of 1,650 entries over every page: kept as a list it lost its volume, issue and page
columns and wove the two columns. Left as text, the form converts whole, and the index gives up
on W-83 (its tables do not reflow), as it did before W-401.

**W-1882 A contents list left as it is keeps its page numbers.** *(New in WP-GP; S10, S16
`restorePageNumbers`; changes W-66 and W-480.)* A contents block that S10 made and S16 did not link
or drop (W-480, or no contents found there) shows each entry's number after its title:
"Title … 12" where the page has leader dots, a wide space where it has none. The dots left out, all
but that one mark, count as removed on purpose (W-83). Where less than `RISING_NUMBERS_MIN` of the
numbers rise from one entry to the next, they are shown but do not count as kept text, nor the dots
as removed: a magazine's index of four columns (title, volume, number, page) was read across its
columns, and only its lost numbers had refused it. *Why:* W-480 leaves such a page "numbers and
all", but S10 had already taken the numbers and the dots off its entries, so a PDF that is only the
contents of a larger book kept 52% of its text and was given up, and one that passed lost its
prices or page numbers without a word. With no heading to link to, the number is what says where to
look. The linked contents still shows none (W-77). *Could go wrong:* a contents page that W-77 does not
recognise shows page numbers that a reflowed book does not have; its page list has them.

**W-481 A maths letter is no first letter of a word.** *(New in WP-X; S3 `attachDropcaps`;
changes W-443.)* W-443 takes a lone first letter back onto the line at its right only when the
letter is not a maths letter (Mathematical Alphanumeric Symbols U+1D400–1D7FF, Letterlike Symbols
U+2100–214F) and that line starts with a letter (not a maths one) whose run sits within
`DROPCAP_REST_BASELINE_EM` of the letter's size of its baseline. *Origin:* new. *Why:* in a paper
set with Unicode maths, every variable before its subscript ("𝐼" + "m]}", "𝑑" + "i(𝑅) = 𝑡1")
was glued to it as one run on the subscript's line; the subscripts lost their place and the
paper gave up on W-92 (maths) instead of converting.

**W-482 Close columns are measured by prose rows only.** *(New in WP-X; S6 `rowGap`; changes
W-421.)* W-421's row gap counts only the rows where the text on both sides of the gap ends and
starts with a word (`WORD_EDGE`: two letters in a row in the last word before it and the first
after it). *Origin:* new. *Why:* a paper's results table (rows "s = 1, t = 2 .869 .263 .871 .805
…", 11 pt, cells under 1 em apart), not yet taken as a float in S6, lined up flush on both sides
of one cell gap; W-421 measured it as a gutter and the table was read as two columns, half rows
after half rows (13 lines out of order on the page).

**W-500 Heading levels follow the contents.** *(New in WP-Y; S18 `settleLevels`, EPUB
`renderContents`; changes W-101, W-102.)* Once the nav is final (S14's entries, the printed
contents page and the notes file added), every heading's level is set from it: an entry's
heading sits one level below the heading of the nearest entry above it that has one (an entry on
a non-heading anchor passes its parent's level down), so the entries at one depth share a level
and no child sits at or above its parent. A heading with no entry sits one level below the
heading it falls under by S14's levels (the last earlier heading S14 put higher). No level is
skipped. The printed contents page's title takes the level of its own entry instead of always
`<h1>`. *Origin:* new. *Why:* in the wide set, 92 books had contents entries nested against
their heading levels and 62 skipped a level (all h1 → h3). The causes were many but all of one
kind: S14's levels and the nav's tree came apart. A book bookmarked under one top entry (its own
title) showed its printed contents as an h1 under that h1; newsletters ranked by style opened
with h2 items before the first h1 (siblings of the h1s in the nav); theses set chapter heads at
h1 and their numbered sections at h3 with nothing at h2; Word outlines matched sections at
outline depth 3 under depth-1 chapters. The nav is what a reader shows, so the levels follow it.

**W-501 A contents page holds no sections.** *(New in WP-Y; S18 `contentsLeaves`.)* A nav
entry that lands on the printed contents, or on a heading that names a contents page (W-100's
titles: "Contents", "Inhalt", "Sommaire", …), has no children: any entries under it follow it as
its siblings, before W-500 sets the levels. *Origin:* new. *Why:* a magazine whose "CONTENTS"
title was its largest type (style rank 1) gathered every article of the issue under it in the
nav; an outline can do the same with a "Contents" bookmark over the chapters.

**W-502 A bookmark spelt another way names its heading.** *(New in WP-Y; S14 `titleSimilarity`,
`extendedTitle`; changes W-54.)* W-54's title match takes no account of accents on Latin
letters ("Declaration d'interets" for "Déclaration d’intérêts"; marks in other scripts stay),
and counts two words of `SPELLING_MIN_LETTERS` or more that differ by one letter put in, left
out or changed as one word ("Acknowledgements" for "Acknowledgments", a bookmark's typo
"Kreditagrgregate"). The contents label stays the bookmark's own title. *Origin:* new.
*Why:* such bookmarks found no heading: the entry landed on the paragraph after the real head,
and the head stayed body text. (Taking the printed spelling as the label was tried: it only
moved the mismatch from the heading to the bookmark, and Hebrew bookmarks matched headings set
in reversed letter order.) A match that lands on a title whose lone label sits just above it on
the page ("4" over "SAME, SAME BUT DIFFERENT", the entry "4 · Same, Same but Different") joins
that label as W-341 does when the entry lands on the label; a looser match finds such titles
alone, and the number was left behind as a stray paragraph.

**W-520 A side block on the column's baselines is a column of its own.** *(New in WP-Z; S6
`sideBlock`, the last test in `detect`.)* When no other test finds a gutter (W-23's normal,
narrow, flush and index tests, the W-117 grid), a gap of at least the normal
gutter (`COLUMN_MIN_GUTTER_EM`) still splits the page in two when the side with fewer letters is
a block of running text beside the other: both sides hold `COLUMN_MIN_ROWS` rows or more, the
fuller side has `COLUMN_MIN_CHARS_PER_ROW` per row, the fewer side is not figure labels, it has a
line beside at least `SIDE_BLOCK_ROWS` of the fuller side's rows over its own height,
`SIDE_BLOCK_ROWS` of the fuller side's lines there are running text (a callout beside a chart's
labels is left to the other rules), and its
lines run on: at least `SIDE_RUN_ON_MIN` of its line pairs, and `SIDE_RUN_ON_SHARE` of them, are
two lines of running text (`PROSE_WORDS` words of two letters or more, no gap of an em between
runs) where the first ends in a letter, comma or hyphen but not a stop, colon or semicolon
(`SENTENCE_END_TEXT`, `RUN_ON_END`) and the next starts with a lower-case word.
*Origin:* new. *Why:* magazines set a boxed note or a tip beside a column on the column's own
baseline grid, under 15 % of the page's rows high, so W-24 (share of rows) and `sideColumns`
(own pitch) both missed it and `joinRows` merged box and column row by row: one magazine issue
had 8 pages with every line of a sidebar woven into the article. A label or term column (each
line starts afresh, or a term only where an entry starts) fails the run-on or the density test
and stays with its rows; so do code beside its comments ("x:z" … "# 3 columns total"), keyword
tables and interlinear glosses, which the word and cell tests keep out. A side block's gutter never
joins the book's grid (W-117): taken there, it moved a three-column page's gutters and put a
box's heading before the third column.

**W-521 Rows that run through the page's gutters are a block of their own.** *(New in WP-Z; S6
`crossingRuns`, in `orderFlat`.)* On a page with gutters, each strip (W-23's blocks) is cut at
runs of at least `COLUMN_MIN_ROWS` rows that cross them: a row crosses when a run of it goes
through a gutter, reaching `THROUGH_EM` past each side, and no line of the row is a column's own
line (inside one column and at least `COLUMN_LINE_SHARE` of its width), and the run has gutters
of its own (W-23's normal test on its lines alone). Shorter uncrossed runs
between such a run and the strip's edge or another run (an entry's short last line) join the
run. Each part is then ordered on its own, so a block with gutters of its own is read in its
own columns. *Origin:* new. *Why:* a three-column article ended, closer than a blank line, in a
two-column reading list in smaller type; the list's lines ran through the article's gutters and
it was read as bands with its two columns joined row by row. A caption that only reaches into a
gutter beside the columns' own lines, or lines over two of three columns beside the first
column (`besideSpans`), cross nothing and keep the columns' order; a wide paragraph across the page
has no gutters of its own and stays a band in its strip (cutting it out left a short piece beside
an imprint to be joined row by row).

**W-540 A head that opens with the entry's title is its heading.** *(New in WP-AA; S14
`findOpening`, `opensWithTitle`, `cutNumberedRest`; changes W-54.)* When no block matches an
outline entry's title (W-54's match, its cut and W-464's verse try), a block on the target page
(after the entry's y first) that opens with the title's words, whole, and goes on is the
heading, when it is no longer than `HEADING_MAX_WORDS` words and either an S10 head candidate or
a short paragraph (W-54's `eligible`) set all in heading type (`HEADING_SIZE_RATIO` × B or
more). A section number or label the title leaves out does not count ("3.3 Font expansion
pdfTEX 0.14f" for "Font expansion"); a title of one letter never matches (an index's "A" over
its first entry). The contents label stays the bookmark's words, unless they are a label alone
("Chapter 3" takes "Chapter 3 The Study", as W-54's label extension). When the title is the
head's first lines and the next line opens with a section number ("Chapter 6" over "6.1
Quadrant C"), the head is cut there and the lines after become a paragraph, which the next
entry may take as its own heading; such a cut may take a head another entry points at more
closely (W-230), since it leaves that entry its part. A paragraph W-54's run-in cut takes
(`findRunIn`: the title is its whole first line, or ends at a stop) is left to that cut, so a
magazine's "REPORTAGE" over its article's first line stays a head of its own. *Origin:* new. *Why:* on the open sets the
most common "lands on a paragraph" contents entries pointed at the right block: a thesis outline
gave "Chapter 3" and "The Study" as two entries over the one head "Chapter 3 / The Study", a
manual set each section head with its engine versions on the same line, a report's display
heads ran on past the bookmark's words in 30 pt. The title's words had to be the head's whole
leading words, so a head that only shares a word with the entry is never taken.

**W-541 A label before a space.** *(New in WP-AA; S14 `similarity`; changes W-54.)* An entry
that opens with a label (W-44's `isLabel`: "Chapter 3", "第１章", "Part II") and a title after a
space, with no colon or dash, also matches its title alone, as W-54 already matched "Chapter
XII: Optics" by "Optics". *Origin:* new. *Why:* a Japanese report's bookmarks read "第１章
死因究明等に係る人材の育成等" over chapter pages that print the title alone in 25 pt (no
label in the text there); the entries landed on the title as a paragraph.

**W-542 Page numbers on a magazine's entries.** *(New in WP-AA; S14 `pageNumbered`,
`pageNumberFree`.)* When `ENTRY_PAGE_NUMBERS_MIN` or more of an outline's entries open with a
number of two to four digits within `ENTRY_PAGE_NUMBER_SLACK` of the place of the page they
point at ("036 NixieGraph" on the PDF's 36th page), every such entry is matched and labelled by
the rest of its title. *Origin:* new. *Why:* magazines bookmark their contents page as it is
printed, page numbers first; "036 NixieGraph" did not match the head "NixieGraph", and the
contents showed the numbers of pages an EPUB does not have. One-digit numbers and outlines with
fewer such entries are left alone: a paper's "2 Methods" may sit on its second page.

**W-560 Columns inside columns, and side boxes one by one.** *(New in WP-AB; S6
`orderRegions`, `sideBlock`; changes W-320 and W-520.)* (a) W-320's second look at a column
region is taken again on the columns it finds, down to `NESTED_MAX_DEPTH` levels: a column
found inside a column is ordered on its own lines in turn. (b) W-520's side may hold several
boxes down the page, parted by more than two lines' blank space (twice the larger size): each
box needs a line beside `SIDE_BLOCK_ROWS` of the fuller side's rows over its own height, not
the whole side over the span from the first box to the last; the run-on test still counts the
side's line pairs together. (c) W-520's running-text test on the fuller side counts rows, not
lines: a row whose pieces read as prose when put together is running text.
*Origin:* new. *Why:* (a) on a two-page magazine spread the page split at the spine, each
half at its own gutter, and the right half's last column kept the caption set beside it at its
own smaller pitch: the two came out woven line by line (9 broken joins on one page). (b) a
product review set a callout high up beside its column and a verdict box at its foot; taken as
one side they covered under half the column's rows over their span, and every row of both was
joined into the column's line. (c) a loose justified line in that column came as one line per
word, and its single words failed the prose test eight times over.

**W-600 A diagram of text boxes is a figure.** *(New in WP-AD; S16 `boxDiagrams` in
s16-diagrams.ts, a step of W-114 after its graphic clusters.)* On each page, a **text box** is
a painted path (filled or stroked) at least two of its text's ems wide and one tall that holds
the whole of each line whose middle lies in it, at least one. A text box that holds another is
a **container** (a swim lane's band, a frame round the chart); a text box within
`DIAGRAM_CELL_GAP_EM` × B of another is a table's cell and leaves the test. A **connector** is
any other path that holds no line and no text box (an arrow, a line, a dash, an arrowhead).
Connectors within `DIAGRAM_LINK_EM` × B of each other are one; a connector touches the text
boxes it comes that close to and **links** them when it touches two. Text boxes, connectors and
containers that touch (a container touches what it holds) make a group, and a group is a
diagram when it has at least `DIAGRAM_MIN_BOXES` text boxes, a connector that links, and two
text boxes side by side (heights overlapping, widths not). It is no diagram when a line of
running text (`DIAGRAM_PROSE_WORDS` words or more, at the body size or larger) lies inside it
outside every text box, nor when the words inside its box but outside its text boxes (a
container's own lines among them) are more than `DIAGRAM_MAX_LOOSE_SHARE` of all its words: a diagram carries its words
in its boxes, while a map's street lines reach its name tags and its legend (a numbered list in
small type beside them) is text to read (a map's ground and blocks are containers of its tags, so the legend on them
counts as outside). A diagram is a figure candidate over its boxes, containers and linking
connectors, with the nearest caption (W-114's later steps then run on it: labels, merges,
sub-figures). Its words are the figure's (the float's text, alt and content-lost ledger as any
W-114 figure). *Origin:* new. *Why:* a report's flow chart and a swim-lane process (25 coloured
boxes of 4 pt sentences, arrows between them) came out as loose sentences read row by row
across the chart, mixed with the body text: W-114 leaves text tints out of its clusters, and
what was left, uncaptioned (the caption sat above an introduction), held over 60 words and
four times its paths in words, so it was taken for a sidebar. Boxes with no connector (a row of
callouts), touching cells (a shaded table) and boxes set among running text stay as they were.

**W-601 A ruled grid is a table, whatever its cells hold.** *(New in WP-AD; S16 `cellGrid` in
s16-diagrams.ts; changes W-114 steps 2 and 3 and W-27's frame test.)* A cluster's thin pieces
(at most `FLOAT_TINT_THIN_EM` × B thick) are its rules: upright pieces at one x (within 1 pt) a
divider, level ones at one y a row rule. The cluster is a **ruled grid** when a divider lies
inside its box (not at its edges), no run of text crosses a divider where that divider is
drawn (S3 may have made a row's cells one line, its pieces apart), at least `GRID_MIN_ROWS`
bands between row rules hold text on both sides of one inner divider, at least
`GRID_MIN_FILLED_SHARE` of its cells (between neighbouring dividers and row rules, the box's own
edges among them) hold the middle of a run of text (a street map's blocks are cells too, nearly
all empty), and W-130's `tableGrid`
can part its lines into cells (`textGrid`): a grid it cannot part (cells spanning rows, a list
in a cell) would only be drawn as a picture of a table, so it is left to the older tests. A
ruled grid with no picture is a table (W-130 then writes it as text): it is not dropped as a
frame round an aside, not cut into bands at its prose-wide lines (the cut is skipped only when
the grid test passes on step 2's own lines, captions left out, so a cluster kept whole there is
a table here), and neither the boxed-prose
share nor the 60-word limit for uncaptioned clusters applies to it. A table's rule stack from
step 1 that the grid overlaps gives way to it (and hands it its caption): a stack may run from
one table on into the next or into the notes under it, and widened by both grids it made one
region that no grid could part. *Origin:* new.
*Why:* a software manual's option tables (an option's name, then its description in sentences,
every cell framed, rows shaded in turn, often a whole page tall with no caption) read like
prose cell by cell. W-114 dropped the frame as an aside's, or cut it into bands at each
description line; S6 then read all the names before all the descriptions, or joined a name's
row into the middle of its description ("Values If checked, symbol values will be updated").
*Changed in WP-HF (S16 `closedGrid`):* a table with fewer such bands (a row of heads over one row
of sentences, or with an empty cell) that would be drawn as an uncaptioned figure is a table too
when every column rule and row rule runs over `CELL_RULE_COVER` of the box, there are two columns
and two rows or more, no text crosses a column rule, each cell of the first row has words and
`tableGrid` can write it. It is closed on all sides, so it takes in only further rows
closed by the same side rules (`closedRows`), not loose lines under it (W-140). *Why:* its sentences were only in a picture with no description.

**W-602 A first row of sentences is no header.** *(New in WP-AD; S16 `tableGrid`, changes
W-130.)* W-130's one-row header is taken off when a first-row cell holds `HEAD_MAX_WORDS`
or more words of three letters or more and ends at a stop (. ! ? : ;, before a closing quote or
bracket): the table has no header row. Short labels with stops (quarters such as "2. Q. 3. Q."
or "2° tr. 3° tr.") are no sentence. *Why:* a table carried over from the page before starts
with a row of data; as `<thead>` its name and description were bold, and a narrow screen's row blocks (W-135) wrote
every later row under them as "header: value".

*(Changed in WP-FP.)* When all populated cells begin with a hash,
a number and a label, and the numbers increase down each column
and across to the next, keep the first row as data. Require a full
first row and retain blank positions in later rows.

*(Changed in WP-FM.)* Demote a single left-to-right header when its
stub has at least two words of three or more letters, its other cells
are at least three decimal measurements with a repeated value and
at least two later labelled rows have decimal measurements throughout.
Keep integer years and distinct decimal headings.

*(Changed in WP-BA.)* Every header row is tested, not only a header of one row: with
W-1042 a header may end lower, and a row of data with a sentence in a cell under it makes no
header.

**W-115 Reference lists.** *(New in paper round.)* The paragraphs after a "References" /
"Bibliography" / "Works cited" heading, up to the next heading of the same or higher level, or
(with no heading) a run of at least 2 × `REFERENCE_MIN_ENTRIES` paragraphs starting "[n]" in the
back half of the book, are a reference list. Make one block per entry: a fragment carries on the
previous entry when it is indented under a hanging first line, starts in lowercase, a digit or
punctuation, follows an entry ending in "-", "," or a joining word, or is a URL; an entry label
("[12]", "12.", "(12)") or an author start at the entry's left starts a new one. Joins drop a
line-end hyphen inside a word and add no space inside a URL. Entries get class `reference`
(hanging indent, left aligned). Internal links on bare numbers inside entries (page and
equation numbers mis-linked by W-103) are dropped; external links stay. Citations link to their
entry only when the PDF has link annotations (W-103). *Origin:* new. *Why:* papers split
references across columns and pages; one entry per block is how a reader scans them.

*(Changed in WP-H round.)* An entry label is never a year (1500 to 2099): "(2016)." or
"2019. Title" at a line start is the date of the entry above and joins it. *Why:* author-year
lists (preprints, conference papers) broke each entry at its date line into two blocks.

*(Changed in WP-BB.)* An entry may also open "Surname, Firstname (year)" or "Surname,
Firstname:" (a full first name, as German and Portuguese lists print). Every list W-1060 finds gets
the same treatment as the own list, and reference numbers are unlinked over all of them.

*(Changed in WP-BI.)* On one page and in one column, a part at the entry's own left that opens
with a number after an entry that closed (a stop, a bracket or a number) starts a new entry: a
turnover at that left would have filled the line before it ("4’633 Adoptionen allgemein (1863–1997)"
/ "9’71 Vormundschaftsprotokolle …", shelf marks, a chronology's years). An entry label at the
hanging indent, after a line that stopped in a word, in an entry that has no label of its own, is
a turnover ("… in Kraft seit dem" / "1. 1. 2003, AS 2003 415"). *Why:* archive lists and
chronologies were glued into one entry, and dates that turn over were cut off as entries.
Anywhere, a part that opens with a bare number before a capital ("53 Cody D Murray", "21Rezayi,
T.") that is the entry's own bare number plus one is the next entry, over a page or column turn
too. *Why:* lists numbered without a stop or brackets were read as one entry.

**W-82 Cover.**
1. If page 1 is image-only, or one image covers at least `COVER_IMAGE_AREA` of it, that image is
   the cover, and page 1 is removed from the flow.
2. Otherwise, render page 1 at `COVER_RENDER_PX` as the cover. Remove page 1's text from the flow
   only if it has at most `COVER_MAX_WORDS` words, which means it was a typographic cover.
3. If no renderer is available, write no cover image, and say so in the report (W-111) so the
   host app can add its own, for example with `updateEpubMetadata` (W-113).

A cover passed by the caller (`metadata.cover`, W-97) always wins over steps 1–2. Page 1 is then
still removed from the flow under the same conditions, so the book does not show two covers.

*(Changed in WP-FJ.)* When step 2 duplicates the first page of an article
already present as reflowed text, open at the chapter and keep the facsimile
available from the cover landmark. Require an ordinary text page without
source images, a positive-area figure or a page-picture fallback. Count more
than `COVER_MAX_WORDS` in ordinary paragraph lines on that page alone.
Exclude titles, bylines and title-page paragraphs. Use W-112 for the spine.

*(Changed in WP-G round 2.)* Three guards on removing page 1:
- a one-page document's text is never a cover (no other page has body text): a 40-word letter
  was removed whole, leaving an empty book;
- words are counted per script: each Han, Hiragana or Katakana character is a word, and a run of
  an unspaced script (Thai, Lao, Khmer, Myanmar, Tibetan) counts one word per
  `UNSPACED_WORD_CHARS` (5) characters. A Chinese, Japanese or Thai article's first page read as
  under 40 "words" and was removed, so the retention check (W-83) gave up;
- step 1's image cover removes page 1 only under the same word test: a page with a text layer
  over its picture (a scan with OCR) keeps its text. A scanned journal lost its first page of text.

Page 1 is never both the cover and a page of the book. *Why:*
every reader's library view needs a cover.

**W-151 A title page stays in the book.** *(New in WP-K; S16, changes W-82 steps 2 and the
caller's cover.)* A rendered typographic page 1 (step 2), and page 1 when the caller passes
the cover, are no longer removed from the flow: page 1's text stays as text. Only step 1 still
removes page 1: a picture covering the page (or an image-only page) is the cover, and the page
says nothing a reader loses, apart from the text drawn in that picture. *Why:* the drop ledger
(W-150) showed the most common loss of body-size text on page 1 was a title page taken as a
cover: the title, subtitle, authors, edition and publisher credit left the book, and the cover
picture is no text a reader can search, resize or have read aloud. A cover that repeats the
title page is the lesser fault. *(When in doubt, keep.)*

**W-152 A drawn chart keeps its Artifact labels.** *(New in WP-V; S16, changes W-114 step 3.)*
Producers often tag a vector chart's tick labels, legend and axis titles as Artifact, so S5
makes them furniture (W-05). Those lines inside the page's middle (not the outer
`ARTIFACT_EDGE_SHARE` at the top or bottom, where running heads and letterheads sit) are
*chart labels*:
- W-114's "a rule beside a running head is furniture" test no longer counts them. Every path
  of a chart lies beside one of its labels, so the whole chart had left the clusters, and the
  chart vanished: only its caption stayed, and its labels were dropped as one-off furniture.
  Paths beside the page-edge Artifact lines (running heads, letterheads) still stay out.
- A figure found from drawn paths (not from text alone) takes them as labels, like its own
  text lines (`FLOAT_LABEL_REACH_LP`), and draws them in its picture; they become float lines,
  so they leave the drop ledger (W-150). Nothing else takes them: Artifact lines near no
  graphic stay furniture.
The prose tests are unchanged and still look only at text lines, so prose is never swallowed
by a chart for this. *Why:* the drop ledger's one-off-furniture audit showed charts drawn as
paths, with Artifact labels, gone from bank, audit-office, labour-agency and thesis reports of
the new-publisher set. No new limit.

**W-580 JPEG 2000 and JBIG2 pictures decode.** *(New in WP-AC; extractor, with W-120.)* pdf.js
decodes JPXDecode (JPEG 2000) and JBIG2Decode pictures with WebAssembly decoders that it asks
the document's data factory for (`wasmUrl` files `openjpeg.wasm`, `jbig2.wasm`). The factory
now serves them from the pdfjs-dist package, as it serves CMaps and standard fonts: from disk in
Node, as bundled asset URLs in the browser. *Why:* the factory refused them, so every such
picture failed to decode, both as pixels and in a render of its box; the render showed only the
colour behind it, and S16 kept that flat box as the picture. A magazine whose article photos
are JPEG 2000 came out with every photo a grey rectangle (31 of 47 pictures), another with 21
of 75. No new limit.

**W-581 A photo handed over as pixels is written as a JPEG.** *(New in WP-AC; S16
`encodePicture`, changes W-80.)* A picture the extractor hands over as pixels (not as a JPEG
file) was always written as a PNG. When its PNG takes over `PHOTO_PNG_BYTES_PER_PX` bytes a
pixel and it is opaque, it is a photo: the extractor's canvas encodes it as a JPEG (quality
0.85, as page renders are), kept when smaller. Flat drawings, charts and scanned text compress
far below 1 byte a pixel as PNG and stay PNG, as do pictures with transparency. *Why:* with
W-580 the JPEG 2000 photos came back as pixels, and the magazine's EPUB grew from 2 MB to 37 MB
as PNGs; as JPEGs it is 10 MB.

**W-620 The next item of a series starts a paragraph.** *(New in WP-AE; S9 `seriesMarker`,
`seriesNext`, a hard signal (d) of W-36.)* A series marker opens a line: an optional
capitalised word ("Zeile", "Step"), then a number of up to three digits, a letter or a roman
numeral, closed by ".", ")" or ":" or set in brackets, and a space. Line k opens a paragraph
when, walking back over the lines set further in than k (the previous item's turnover lines),
the first line at k's left carries the marker just before k's in the same counting: the same
word and brackets, the number, letter or numeral one less ("c." then "d.", "Zeile 7:" then
"Zeile 8:", "ii." then "iii."). It holds whatever the measure says: W-62's mid-sentence guard
(a number after a full line that ends no sentence continues it) gives way. A wrapped sentence
whose line starts with a number has no such marker on the line before it at its left.
*Origin:* new. *Why:* with W-460 a few item lines ending in commas about the same place made a
wrap run (W-34's hidden picture), so each item line had "no room" and the guard took "d.",
"e.", "f.", "g." for words of one sentence; numbered question lines ("Zeile 7: …?“" /
"Zeile 8: …") ran together the same way.

**W-2099 The next of a run of paragraphs numbered in levels.** *(New in WP-HT; S9
`numberedIndentNext`, a hard signal (d) of W-36.)* W-620 and W-62 read numbers of one level, and
their items' other lines are set further in. A paragraph numbered "2.4." with a first-line indent has
its other lines further out. Line k opens a paragraph when it starts with a decimal number and a
letter, the line above starts further out, and the last line above that starts as far in opens with
the number before it (as many levels, the last one more). *Why:* where the indent is not measured
only a full stop or room at the line's end parted such paragraphs, and Thai sets no full stop: five
numbered instructions ran together as one paragraph. *Could go wrong:* none seen; two lines of one
paragraph that open with numbers in sequence, both set in, would part.

**W-621 A measure that wider lines run past is a wrap.** *(New in WP-AE; S9 `regionFrame`;
changes W-460.)* Before W-460's measure becomes the region's edge, the lines that start at the
column's left or indent and end past it (hanging punctuation allowed for) are measured too: when
`WRAP_RUN_MIN` or more of them reach a common wider edge, that wider measure is the one W-460
snaps to, and it never takes the region's edge on its share alone (W-31's percentile decides,
as before W-460). W-34 then finds the narrower lines' wrap. A caption beside the column's foot
starts elsewhere and still does not count. The narrow measure must itself hold `WRAP_RUN_MIN`
lines that start at the column's left: text wrapped beside a figure is body text, while a
quotation inset from both sides starts further in and keeps its own measure (else its full
lines gain room, and a paragraph's indented first line no longer reads as one). *Origin:* new.
*Why:* a column that runs beside a
figure for more than half its lines took the figure's narrow measure as its own, so the full
lines above and below had no room anywhere and short lines that end paragraphs (question lines,
list items) were joined.

**W-622 A term over its indented definition.** *(New in WP-AE; S9 `softBreak`.)* Inside a prose
segment, L2 starts a paragraph when L1 sits at the segment's first left, carries no list marker,
is not centred and had room for L2's first word (W-34), and L2 starts further in than a hanging
indent's tolerance and is not centred: a term on a line of its own over its definition. A
paragraph's first line that had room for the next word ended on purpose. L1 must also have had
room for that word against L2's own right edge: a hanging-indent reference's first line wraps
where its indented second line ends, however loose the region's measure. *Origin:* new. *Why:*
once W-461 read a definition entry with a hyphen in an address ("autogen-" / "users@…") as
prose, the term ran into its definition as one paragraph, unlike its sibling entries.

**W-623 Notes fill a page.** *(New in WP-AE; S10; changes W-45.)* A page whose last body block
ends within `ORPHAN_LINES` × LP above the top of its note zone is not short: the notes take the
space below the body. *Origin:* new. *Why:* a page of a book whose footnotes filled its foot
counted as short, so the next page's first line took W-42's "after a short page" cue and a
question line came out as a bold heading-like paragraph.

**W-624 German closing quotes end a sentence.** *(New in WP-AE; S9 `endsSentenceText`, S12
`endsSentence`; changes W-35.)* The closing marks stripped before the sentence-end test include
“ and ‘, the closing quotes of German and Czech („…“, ‚…‘). *Origin:* new. *Why:* "Zeile 7:
„Soll man … oder nicht?“" ended no sentence, so lines that each held one question ran together
and joined across pages.

**W-640 A sentence runs on past a block set apart from it.** *(New in WP-AF; S12 `apart`,
`heldIn`; changes W-47.)* A block is set apart from a paragraph P when it is a note or a
full-page figure (W-47), a figure, table or blank gap, a caption (S10's `captionOf`, or every
line inside a float region with its caption), or text whose type size (the median of its lines)
differs from P's by more than `SAME_SIZE_TOL`: a pull quote, a box, an advert, a credit line. A
block in the book's body size is never set apart from a P in another size (that P is the box).
S12 holds the earliest paragraph P of a column or page after which every block is set apart
from it, and looks past the blocks set apart at the start of the next columns and pages (whole
ones too) for the first block N that is not. N continues P under W-47's tests with three
changes: N must start lower-case and be set in P's size, and P must hold two lines or more
and stop mid-sentence (no full stop: W-34's "no room" reading is not enough here); P's column ends at the first set-apart
line right below P's last line, in P's column; and the page's text starts at the first
set-apart line or float region above N in N's column (a figure, caption or pull quote on top).
The blocks set apart then follow the whole paragraph, where S15 and S16 already put them. Text
set apart from the held P (a pull quote at a column's foot) never runs on into text in P's
size. *Origin:* new. *Why:* a pull quote, a caption, an advert or a box printed between two
columns or pages took W-47's place as "the next paragraph": the sentence (sometimes a
hyphenated word, "organi-" / "zation") stopped before it and went on after it as a new
paragraph, and a figure page with only its caption ended the paragraph before it.

*(Changed in WP-AW.)* N may open with a capital, a number or a quote when P stops in a word or a
comma and N is set flush in an indented book, in P's size, and opens with no numbered head or
label (W-960).

*(Changed in WP-FU.)* S12 also recognises caption lines supplied by the float detector,
including those printed below the picture’s box. Immediately beneath a captioned table,
a paragraph or verse block beginning with a smaller superscript letter, digit or note sign
belongs with the table when all its lines fit the table’s width. Allow a gap of at most
half a line pitch and an overlap of at most a quarter pitch, measured from the table’s
foot or the preceding note’s last line. Stop at an unmarked block in that span.
The usual sentence, type and indentation tests still govern the join. Keep the captions
and notes in their original order after the completed paragraph.

**W-641 A page of pictures does not end a paragraph.** *(New in WP-AF; S12; changes W-47.)* A
page with no text blocks no longer ends the open paragraph when it holds a float region or an
image at least 2 LP high and 2 em wide (the size S9 treats as an obstacle); a page with nothing
on it still does. *Origin:* new. *Why:* a plate between two pages of one sentence split it.

**W-660 A contents link belongs to the entry it covers most.** *(New in WP-AG; S16
`pageRows`; changes W-102a.)* A PDF link over a printed contents page that overlaps several entry
rows stays only on the entry it overlaps most (by area); a link over no entry row stays on every
row it touches, as before. *Origin:* new. *Why:* press books draw each link rectangle a little
taller than its line, so it grazes the entry below; an entry follows the first link it holds,
which was its neighbour's, and every entry of a contents page landed one heading early.

**W-662 Lines beside a drop cap start where the cap starts.** *(New in WP-AG; S9 `describe`;
changes W-107.)* The lines beside a drop cap take the cap's own left edge as their left, not
the region's frame. *Origin:* new. *Why:* a chapter opening set in a narrower column than the
title above it (the frame's left is the title's) put the lines beside the cap at the frame's left
plus the cap's width, which read as an indent; the paragraph split after them and its end came
out as a block quote.

**W-663 A destination off its page's side names the facing page.** *(New in WP-AG; extractor
`facingPage`; changes W-14.)* An XYZ destination whose left x lies more than half a page width
left of its page names the page before (x + page width), and one more than half a width right of
it names the page after. Only in a book set in spreads (`spreadPoints`): its outline's XYZ
bookmarks point both on their pages and more than half a width off them. A producer that puts
every bookmark at one x off the page (x = −272 on a 453-wide page) points at the page itself, and so does one whose off-page point, moved to the facing page,
lands more than `SPREAD_MARGIN` of the width from every on-page bookmark's x (a spread's
chapters open at the text's left edge; an exported heading anchor lands mid-line).
*Origin:* new. *Why:* a book laid out in two-page spreads keeps the
spread's coordinates in its bookmarks: a chapter starting on a left page is bookmarked on the
right page at x = −381, so its contents entry landed on the next page's first paragraph and the
chapter title stayed a paragraph.

**W-664 Caseless small caps.** *(New in WP-AG; S2 `caselessFonts`, book level after W-107.)* A
font in which at least `CASELESS_MIN_SHARE` of the words of four letters or more (joined across
touching runs of the font) have a lowercase letter followed by a capital, and at least
`CASELESS_MIN_WORDS` such words, has a text map whose case means nothing: all its letters are
given as capitals (one letter for one; "ß" stays). *Origin:* new. *Why:* layout programs set small
caps in fonts whose text map gives some small capitals as capitals and the rest as lowercase, so
titles and names read "TeCHnoLogY", "CAroLine", "reGolaMenti": broken letters to a reader. Real
text flips case only in names and abbreviations ("McLean", "EuGH"), under a tenth of a font's
words even in a law book.

*(Changed in WP-ES.)* Touching runs count as one word only when their baselines differ by no
more than the existing script shift threshold (W-12), measured at the larger run’s size.
Letters at different script levels can otherwise look like a mixed-case word and cause a font’s
indices and variables to be uppercased. Runs of different sizes on the same baseline still join.

*(Changed in WP-FQ.)* Require at least one case change outside the regular pattern
of a lowercase stem followed by a single capital. A font dedicated to scientific labels
can contain many such words with meaningful capital suffixes. They still count toward
the thresholds when the font also shows irregular changes.

*(Changed in WP-GS.)* A font of names with capitals inside them is not a font without case: gene
names came out as "GLCNAC", formulas as "NAOH", a product's name in capitals. A word written the same
in a font whose case is right no longer counts. And in a map without case each letter has one form
("TeCHnoLogY"), while names use both ("GlcNAc", "NaOH"): over the font's different flipping words, at
most `CASELESS_MAX_MIXED` (0.05) of the letters may be in the rarer case of their letter. *Left:* a
font that holds one such name only, not written the same elsewhere, is still given in capitals.

**W-665 A date-stamped file name is no outline title.** *(New in WP-AG; S14 `CODE_ENTRY`;
changes W-159.)* An outline entry of one token that opens with four digits or more glued to four
letters or more and has a hyphen or underscore after ("261123bookname-print") is a code: the
entry goes and its children move up a level. *Origin:* new. *Why:* a press book's outline kept
the print and cover files' names as its two top entries, so the reader's contents showed two file
names with the chapters folded away under one of them.

**W-666 Raised note numbers past 999.** *(New in WP-AG; S8 `startsWithNoteMarker`, S15
`lineMarker`; changes W-33 and W-71.)* A superscript number of up to four digits at the start of a
note-zone line is a note marker (was three). A plain number at a line's start still has at most
three digits. *Origin:* new. *Why:* law books and theses number their notes through the whole book;
from note 1000 on, no note was found, so every later page's notes came out as small body
paragraphs between the text, and the body text was cut at each page's notes. A year opens many a
note's second line ("2014 erschien …"), so the plain form keeps its limit.

*(Changed in WP-AT.)* A superscript number of any length at a note line's start is a marker: its
being raised, not its count of digits, sets it apart from a year or an amount, so the four-digit
bound (a magic number that only moved the bar from 999 to 9,999) goes. The plain form keeps its
three digits. The overfitting audit found the bound changed no file when moved either way.

**W-667 Chapter labels set the chapter level.** *(New in WP-AG; S14 `rankStyles`; changes W-56.)*
(a) Among style keys of one size, a key at least half of whose headings (and at least two) open
with a chapter word and its number ("Chapitre II", "Chapter 3 Methods") ranks first, before the
bold-before-italic order. (b) Every key ranked above that chapter key whose headings are all one
to three words of letters ("Preface", "Introduction", "Table des matières", "Index") is the
chapters' peer: it moves to just above the chapter key and shares its level, and a heading
followed by a peer nests nothing by it. Only when every key above the chapter key is such a
peer: one key above with other titles ("Part One: …", sections set larger than the chapter
labels) leaves the whole order as it was. *Origin:* new. *Why:* a press book set its chapter titles in italic and its
sections in bold at one size, with its front and back matter heads larger: the chapters ranked
fourth, past the last level, and came out as bold paragraphs, missing from the contents, while
the sections sat under "Introduction".

**W-668 Notes with a hanging indent run on.** *(New in WP-AG; S15 `hangingEdge`, `splitZones`;
changes W-71.)* In a note zone, take the lines without a marker, past the first, that start off
the margin. When there are at least `HANG_MIN_LINES` of them, they are at least `HANG_SHARE` of
the lines without a marker, and at least `HANG_SHARE` of them start within the zone's tolerance
of their median x, that x is the zone's hanging edge: a line there continues its note's
paragraph, and only a line further in starts a new one. A zone too short to show its edge takes
the book's (the median offset from the margin over the zones with an edge, when at least
`HANG_MIN_ZONES` have one), if one of its own unmarked lines sits there. *Origin:* new. *Why:* notes set with the
number hanging in the margin and the text indented under itself came out one paragraph per line,
a hyphen at each line end ("Eu-" / "ropäischen"): on the wide set 38 of 167 books with notes had
five or more such notes (law, history and policy books).

**W-700 A note's line-end hyphens are decided like the body's.** *(New in WP-AI; S15
`noteInlines`, `linesToInlines(…, joins)`, index.ts.)* A note's lines are joined with S13's
markers (`lineJoin`): a line ending in a letter and a hyphen leaves a join marker (a line-end
dash keeps its spacing as before, so "Grande -" / "UFCG" stays spaced), and
after S15 `resolveHyphens` runs again over the blocks with the lexicon of the book's text and the
book-level verdict of W-52 (no-hyphenation) already taken for the body. So a compound broken at
its own hyphen ("make-" / "up") keeps it, and a word broken at the line end ("organi-" /
"zation") is joined, by the same steps as body text. *Origin:* new. *Why:* notes always dropped a
hyphen before a lowercase letter, so "make-up" read "makeup" and "socio-economic" read
"socioeconomic" in notes only.

The pass visits a note's further paragraphs (`more`) as well as its first (`forEachInlines`);
their markers had been dropped as strays with the hyphen kept ("lin-guagem").

**W-701 An outline of link-target names is no outline.** *(New in WP-AI; S14 `junkFree`.)* An
outline entry whose title is a lowercase word with a number glued on and nothing else ("ref28",
"bm3") is a link target's name, junk as W-159's are: it goes and its children move up. When no
entry is left, the levels come from style ranking (W-56). *Origin:* new. *Why:* a book whose
outline was only "ref28" and "ref29" took that outline as its contents; every chapter and
section heading was demoted to heading-like, and the contents held two entries.

**W-702 A chapter label takes the display title below it.** *(New in WP-AI; S14 `mergeLabels`,
`displayTitle`.)* A heading that is a chapter word and its number alone ("Capítulo 1", "Chapter
3", "Part II") takes the block right below it on its page as its title (W-44's label + title
form) when that block is a verse block, or a paragraph with no class, of at most
`HEADING_MAX_WORDS` words, not ending in a stop, comma, colon or semicolon, not itself a label or
chapter pattern, set in capitals, bold or at least `HEADING_SIZE_RATIO` × the body size, and
within reach: from the label's baseline to the title's first line's top at most 2 × the largest
of PP, LP, the title's size and the label's size. *(Same round.)* W-44's heading + heading merge
uses the same reach under a chapter word label. *Origin:* new; W-341 does this only when the
outline names the title. *Why:* press books set "Capítulo 1" in 25 pt over a 16 pt bold title in
capitals two or three lines long; S9 made the title a verse block (or the gap was past 2 × PP),
so the contents read "Capítulo 1", "Capítulo 2", … and the title read as a poem.

*(Changed in WP-AL.)* The reach is gone under a chapter word label (W-764): the title is the
next block on the label's page wherever it sits, up to `LABEL_TITLE_MAX_WORDS` words.

**W-703 A body-size chapter label ranks by its title.** *(New in WP-AI; S14 `bodyLabelKeys`.)* A
labelled heading whose label opens with a chapter word and is set under `HEADING_SIZE_RATIO` × the
body size, over a title set at or above it, takes its title's style key for W-56's ranking.
*Origin:* new; W-55 keys a labelled heading by its label. *Why:* "Capítulo 1." in 11 pt bold over
a 19 pt title took the key of an 11 pt bold line and ranked under 11.5 pt bold sections, so the
chapters nested inside their own sections.

**W-704 Figure and table entries in other languages.** *(New in WP-AI; S14 `FLOAT_ENTRY`.)* W-54's
figure and table entries ("Figure 3", "Table 1") include the caption words of other languages:
"Figura", "Tabla", "Tabela", "Tabelle", "Tableau", "Tabella", "Abbildung"/"Abb.", "Cuadro",
"Quadro", "Gráfico"/"Gráfica", "Ilustración"/"Ilustração", "Illustration", "Mapa". *Origin:*
W-54. *Why:* a Spanish report's outline bookmarked each "Tabla n." and "Figura n."; each became an
h1 or h2 that started a new chapter file, and they flooded the contents.

**W-705 Lone undecodable ornaments go.** *(New in WP-AI; S18 `dropLoneOrnaments`, xhtml.ts.)*
U+FFFD (a glyph the text layer could not map to Unicode) standing alone as a word of one to three
("Contents �", "SECTION I �", a table cell's "46 �") is a dingbat: it goes, with the space
before it, when every U+FFFD in its block is such a lone word. A paragraph of nothing else
becomes a section break. Any block with U+FFFD inside a word ("L�educazione") or in a longer run
of undecodable text keeps every one of them: that marks text the reader should see is missing.
A section break whose symbol is U+FFFD or private use is written "* * *". U+FFFD is no word, so
no text is dropped. *Origin:* W-463 strips such ornaments after a label in S14 only. *Why:* the
reader showed a box or "?" after headings and in table cells, and a scene break as a lone box.

**W-706 A chapter title cut into two regions runs on.** *(New in WP-AI; S14 `mergeLabels`,
`titleRunsOn`.)* A labelled heading whose label opens with a chapter word, whose title has at
least two lines and does not end a sentence, takes the next heading on its page as the rest of
its title when that heading's first line is in the size of the title's last line (within
`SAME_SIZE_TOL`) and its baseline at most `TITLE_RUN_ON_PITCH` × that size below. *Origin:* W-44.
*Why:* S6 put a right-aligned "Capítulo 6" and the title's first line in one region and the
title's other lines in another; S10 paired the label with the first line only, the rest became
two more h1 headings ("Contenidos para el Sector Hostelero en Cali:", "Caso Hostal Kasamador")
and the chapter's own entry was lost from the contents.

**W-707 A compound's free half is written in lower case.** *(New in WP-AI; S13
`buildLexicon`, `decideHyphen` step 5.)* W-52's no-evidence step keeps a line-end hyphen as a
compound's when both halves are frequent words; the second half must also be a word the book
writes starting in lower case at least once. A noun the book only capitalises ("Wirtschaft",
"Diskurs") is no free half of "Welt-" / "wirtschaft": the hyphen goes. *Origin:* W-52. *Why:*
with W-700 the notes of German books took W-52's steps, and "Weltwirtschaft" and
"Kartelldiskurs" read "Welt-wirtschaft" and "Kartell-diskurs"; the body text had the same fault.

**W-708 A hyphen repeated at the next line's start is one hyphen.** *(New in WP-AI; S13
`resolveHyphens`, the W-50 branch.)* Portuguese and Polish typesetting repeat a compound's hyphen
at the start of the next line ("bem-" / "-sucedida", "aplica-" / "-se"). When a line ends in a
letter and a hyphen and the next starts with a hyphen and a letter, the second hyphen goes and the
two halves meet: "bem-sucedida". A line-start dash followed by a space is not touched. *Origin:*
W-50. *Why:* W-50 kept both hyphens, so the text read "quebra--cabeças" and "aplica--se" in body
and notes alike.

**W-1200 A hyphen set in a style of its own reads with the word it breaks.** *(New in WP-BQ; S13
`resolveHyphens` and the "book that does not hyphenate" count, `wordBefore`; changes W-50 and
W-53.)* When the text inline before a line join is the line-end hyphen alone (`-` or U+2010,
set in another style than the word before it: an italic or bold word broken by an upright
hyphen), S13 reads it after the text of the inline before it, so W-50's scope test, W-52's
halves and W-53's dash test see the word and its hyphen together. The hyphen is then decided like
any other (joined, kept as a compound, or a dash after a space), and a joined word takes one style
(W-60). A raised hyphen (a charge's minus, a marker), or one after raised text or code (a
literal, never broken by the typesetter), is left as it was.
No text is dropped: only the line-end hyphen goes, as before. *Origin:* W-50. *Why:* the hyphen
alone had no letter before it in its own inline, so W-53 took it for a dash standing alone and
put the book's dash spacing: italic titles in reference lists and emphasised words in the body
read "archeo- logia", "Mana- gement", "o pe- ríodo" wherever the line broke them. *How it
could go wrong:* a true dash set without a space after a word in another style, at a line's end;
it then follows W-52 like a hyphen after that word.

**W-1210 Notes set close under the text are found by their references.** *(New in WP-BT; S8
`bookNoteSize`, `referencedFoot`, `closeZone`, S15's W-74 join; changes W-33 and W-74.)* Many
typeset books put their notes right under the text: no gap of a line pitch, no rule, and a
baseline step short of `NOTE_STEP_LP` (the notes' smaller pitch eats it). Some set the notes in
the size that carries the most characters, so S7 takes the note size as B and W-33's small-type
test fails on every note. S8 now first learns the book's **note size**: on each page, a run of
bottom lines in one text size (the size carrying most of a line's characters outside raised
runs, so a marker run in its own size does not count), smaller than the line above it by more
than `SAME_SIZE_TOL`, holding a line that opens with a marker (W-33) which the page's text above
raises as a superscript reference (the same number or symbol). The size such feet show on the
most pages is the note size, when at least `NOTE_SIZE_MIN_PAGES` pages show it. Then, on a foot
where W-33 finds no zone, the run at the note size is a zone when its first line is that
referenced marker line. Lines at the note size above the first referenced marker are the rest of
the previous page's last note when the previous page has notes and the run is smaller than the
page's text (W-642); S15 then joins them to that note even when it seemed to end a sentence. Else
the foot stays text. No text is dropped: the lines move from the body to the notes. *Origin:*
W-33. *Why:* in press books and edited volumes, notes run into the body's last sentence, and a
note that ran over the page became body text between two pages of the text, breaking the
cross-page join; in a book whose notes outweigh its text, no note was found at all. The three
signals (a smaller size, a marker the text raises, the same size on many pages) are each common
alone; together they mark a note in any book that numbers its notes. *How it could go wrong:* a
table or a list at a page's foot, set smaller, whose first item number equals a superscript on
the page (an exponent); it would need the book's note size too. A note whose marker is not
raised in the text (notes keyed by line or page) is not learnt.

**W-1220 A prefix the book writes with a hyphen and a space keeps both at a line end.**
*(New in WP-BW; S13 `buildLexicon` and `decideHyphen`, inside W-52's step 5.)* The lexicon
notes the words the book writes mid-line with a hyphen and then a space, and the words that
follow them there ("wh- in situ", "wh- de sujeito", "pre- and post-war"). A line-end "a-" + "b"
that steps 1 to 4 left open keeps its hyphen and a space after it (a) when the book writes
"a- b" itself mid-line and "b" at least `HYPHEN_HALF_MIN_COUNT` times, or (b) when step 5 would
join and "a-" is followed mid-line by at least `HYPHEN_HALF_MIN_COUNT` different words that the
book writes that often. *Origin:* W-52 step 5. *Why:* step 5 joins a prefix of under three
letters, so a linguistics book's "wh- pelas" read "whpelas", and a suspended compound at a line
end ("pre-" / "and post-war") read "pre-and". *How it could go wrong:* a text layer with words
broken mid-line ("com- bustors") would look like evidence; what follows such a break is the
rest of the word, seen nowhere else in the book, so it does not count. A compound step 5
keeps ("low-" / "block") is left alone unless the book writes "low- block" itself.

**W-760 Letter-spaced text drawn with tracking reads as words.** *(New in WP-AL; extraction,
`src/extract/tracked.ts` `closeTracking`, called from `pdfjs.ts` `trackedItems`.)* pdf.js puts a
space between the letters of a line set with wide character spacing ("C A P Í T U L O 7"). The
extractor reads each page's operator list beside its text: for every text-showing operator it
notes the letters drawn and where a space was really drawn (a space glyph, or a move of 0.15 em
or more back along the line, a TJ number of −150 or less), and whether the operator was tracked
(character spacing ÷ font size at least `TRACKING_MIN_EM`). A text item with spaces inside is
found in that drawn stream by its letters; each of its spaces stays when a space was drawn there
or the operator changes there (a new word set apart by a move), and goes when neither holds and
the item is letter-spaced or its operator was tracked. When the item's letters occur more than
`MAX_PLACES` times on the page, or two occurrences disagree, the item is left as it is. Only
spaces go, never letters, so no text is dropped. *Origin:* new; W-16-style unspacing in S14 only
joined labels it could match against the outline. *Why:* press books set chapter labels and
titles tracked out ("C A P Í T U L O 7", "I N T R O D U Ç Ã O"): the contents read letter by
letter, W-667's chapter pattern missed them, and the chapters ranked as sections.

*(Changed in WP-AL, same round.)* A gap is measured whole: the character spacing plus the pen
moves after a letter (`drawnOp`). An operator's letter gap is the lower quartile of its gaps
between two letters, or its character spacing if less; a space is drawn where a gap is 0.15 em or
more wider than that, and the operator is tracked when its letter gap is `TRACKING_MIN_EM` or
more. *Why:* a producer set body text with a character spacing of 0.43 em and pulled each pair of
letters back with a TJ kern of +380, so only the word gaps were wide; the first form took the
spacing alone, called the line tracked, and closed its word spaces ("themostcommonmethodof").

**W-2125 Letters set apart, each drawn alone.** *(New in WP-HX; extraction, `letter-gaps.ts`
`closeLetterGaps`, called from `pdfjs.ts` `letterGapItems` after W-760.)* W-760 judges the spaces
inside one text-showing operator. A browser prints a title set with letter-spacing one glyph per
operator, and typesetters break a tracked heading at every kerned pair, so the gaps lie between
operators. Here every glyph has its own box. The gaps between letters that follow each other on one
baseline, in one font and size, are compared: the line's letter gap is their lower quartile, from
the line's own gaps if it has `MIN_GAPS`, else from all the page's in that font and size. When it is
`TRACKING_MIN_EM` or more and at most `LETTER_GAP_MAX_EM`, a gap is only letter spacing if it exceeds the letter gap by less than
`SPACE_MIN_EM` on a line that draws space glyphs, and by less than `PLAIN_LINE_SLACK_EM` on one that
draws none. A gap with a space glyph in it always stays, and so do gaps beside digits. A sign after a
letter (full stop, comma, colon, apostrophe, hyphen, dash) is judged like a letter. Code
and maths stay as they were. A listing sets its letters on a grid, so a line with a sign of code
(`CODE_SIGN`), with a semicolon at its end or a full stop inside a
name ("page.lines"), is left alone. Variables stand beside each other with
a gap of their own, which the reach of a root or a product needs ("√(M T)"), so these are left too:
a line with a maths sign, letters in a maths italic font (`MATH_FONT`) or of the maths alphabets, and
letters in an index or exponent (smaller than a letter that stands before them, `SCRIPT_SIZE`, and off its
baseline). Only spaces go, never letters. The walk runs only on pages with items made of one- and two-letter pieces
(`letterGapsWanted`). A letter gap of `WORD_GAP_EM` or more may be a word space, so it counts only
where the page's text in that font and size is mostly set apart: a list of single letters ("f ʃ h z")
stays one. A larger capital before the small capitals of its word is judged by their line's letter
gap. *Why:* titles read "The Art o f Wa r", and all section headings of a journal
"a s horT h i s To ry": they were no headings, and no search found them.

**W-1550 A single wide gap in a pair of glyphs.** *(Changed in WP-EJ, W-760.)*
A compositor can position text in pairs. One pair spans a word break and uses
character spacing for its entire gap. Where the extractor already reports a
space at that gap, keep it if it spans at least a tenth of an em and the same
item contains a tightly set pair in that font. Require at least two wide
gaps on the page, and a majority of text operations drawing tightly set
pairs. An occasional pair in ordinary typesetting may instead be a tracked
short word or a number whose digits should stay together. Apply the same test to the two gaps
around an isolated digit or dash. Otherwise the only gap in the operation
becomes the estimate for tracking and the words run together. A spaced title
can look similar. Exclude letter-by-letter items and keep W-760's agreement
check across repeated text.

**W-761 Front and back matter set larger than the chapters share their level.** *(New in WP-AL;
S14 `rankStyles`.)* In W-56's ranking, a style key larger than the chapter key (W-667) is no nest
above the chapters when every heading in it stands outside the run of chapter headings (before
the first or after the last) and none of them is a chapter or part label: it is the chapters'
peer. As in W-667, the peers move only when every key above the chapter key is a peer or a part
key (W-762). *Origin:* W-56, W-667. *Why:* a book set "Acerca del presente libro" and "Acerca de los
autores" at 24 pt over 20 pt chapter labels; W-56 made the two an h1 nest and every chapter sat
inside the front matter's entry in the contents.

**W-762 Part labels rank above the chapters.** *(New in WP-AL; S14 `PART_START`, `rankStyles`.)*
A style key whose headings open with a part word and a number ("Parte 1", "Primera parte",
"Part II", "Teil 2", "Część 3"; part, partie, parte, teil, deel, część with a number or an
ordinal in English, Spanish, Portuguese or Italian) ranks first, and the chapter key
is the largest labelled key that is not a part key. A part key is never taken as a peer of the
chapters (W-667, W-761). *Origin:* W-56, W-667. *Why:* parts and chapters set at one size took one
level, or the part key swallowed the chapter key as a peer; the contents read parts and chapters
side by side, or chapters nested under each other.

**W-763 A chapter label in a style of its own takes the chapter key.** *(New in WP-AL; S14
`rankStyles`.)* A heading whose label is a chapter label (W-667's pattern), the only one in its
style key, set no smaller than the chapter key's size, is ranked as the chapter key. *Origin:*
W-56. *Why:* one chapter label of a book came in another font ("Capítulo 13" in italic) and
ranked as a key of its own, nesting that chapter one level down.

**W-764 A chapter label takes its title wherever it sits on the page.** *(New in WP-AL; S14
`mergeLabels`, `displayTitle`.)* Under a chapter word label (W-702), the title block is the next
one on the label's page whatever the white space between them; the title may be up to
`LABEL_TITLE_MAX_WORDS` words. W-702's reach (2 × the largest of PP, LP and the sizes) is gone,
for the heading + heading merge too. Other labels keep W-44's 2 × PP. *Origin:* W-702. *Why:*
press books set the chapter label high on the page and the title half a page below it; the label
stood alone in the contents and the title was a second heading.

**W-765 Display lines before the contents page are title-page text.** *(New in WP-AL; S14
`contentsPage`, `titlePageHeads`.)* The contents page is the first page with a contents title
(S16's `isContentsTitle`) on a page before the larger of `FRONT_MATTER_PAGES` and
`CONTENTS_FRONT_SHARE` × the page count. A heading candidate on a page before it, on a page with
no running text (no paragraph of more than `RUNNING_TEXT_WORDS` words), that is not a contents
title or a chapter pattern, joins W-56's front set: a heading-like paragraph. *Origin:* W-56's
opening-page display text. *Why:* a series name, the book's title, the publisher's line and the
dedication on the half-title and title pages were h1 headings and opened the contents. *(Same round.)* The printed contents run on
over the pages after its page while two or more of a page's paragraphs, and at least half,
end in leader dots and a page number (`LEADER_ENTRY`); every heading candidate on such a page
but a contents title joins the front set too: the second contents page's "CAPÍTULO VI" in
bold was an h1.

**W-766 A title set in two heading blocks runs on.** *(New in WP-AL; S14 `mergeLabels`,
`titleContinues`.)* Two heading candidates on one page, neither a label, the second neither a
chapter pattern nor opening with a digit, not both bylines, join with a space when the first ends
in a colon, comma or dash or the second starts in lower case, together at most
`LABEL_TITLE_MAX_WORDS` words, in one size (`SAME_SIZE_TOL`), the second below the first by at most
2 × the largest of PP, LP and the size. *Origin:* W-44, W-706. *Why:* titles broken after a colon
("Un trilemma nel teatro:" / "deridere, punire o mortificare?") came out as two headings and two
contents entries. *(Same round.)* The second block must not end with a colon itself: a column of
terms ("ANC:", "ARNHE:", "CHE:" in a list of abbreviations) chained into one run.
*(Same round.)* A joined title counts as its pieces in W-56's style counts (the one-off rule and
the opening page's display text): the join mends the text and leaves the ranking as it was. A
magazine's article title in a size used nowhere else, set as "3D printing" / "and DIY", had kept
its heading because the two pieces made the style count two; joined, it fell to a one-off and lost
its contents entry.
*(Changed in WP-GC)* A block that opens with its own letter ("a. Results") starts a head: it does
not run on from the title over it.

*(Changed in WP-AP.)* W-849: headings stacked in display capitals continue each other whatever their sizes.

**W-2141 A lone bold line in the text is no title page.** *(New in WP-HI; S14 `underText`, W-56
step 6.)* A one-off heading style on the first pages is `heading-like`, not `title-page`, when a
heading that stays comes before it and its own page has body text above it (a paragraph longer than
two headings). The first page, and a line centred or set at the right, stay title-page
text. W-55 has the same exception with an outline. *Origin:* new. *Why:* a bold sentence over a list on a form's second page was centred, without its bold. *How it could go wrong:* the name
of a press under a long blurb on a title page is bold at the left, not centred.

**W-2111 A term and its description are no title.** *(New in WP-HI; S14 `describedTerms`, before
W-766.)* Where W-766 would join a heading that is bold throughout with one that has no bold and opens
in lower case, and the page holds two such pairs or more, the second of each is a paragraph. *Origin:*
new. *Why:* a box of terms ("**Url: Uniform Resource Locator**" / "stringa che inseriamo …") came out
as headings of a term with its whole description. *How it could go wrong:* two titles on one page,
each with a regular subtitle in lower case in the title's own size, give their subtitles as text.

**W-767 Bylines are not headings.** *(New in WP-AL; S14 `isByline`, `bylineHeads`.)* A byline is
one to a few person names (words with a capital and lower case or initials, name particles such
as "de", "dos", "van", joined by commas, "and", "e", "y", "und", "et", "&", an optional note mark).
A style key whose headings on the pages after the contents page are all bylines, on two pages or
more, at least half of them right below a heading of another key on the same page, joins W-56's
lettering set: its headings become paragraphs. *Origin:* new. *Why:* edited volumes set each
chapter's authors under the title in a heading style; they ranked as sections, and every chapter
had its authors as a child entry.

**W-768 A chapter title that S9 set as verse is a heading.** *(New in WP-AL; S14 `verseTitles`.)*
A verse block of at most `HEADING_MAX_LINES` rows and `HEADING_MAX_WORDS` words, ending in no stop
or semicolon, at least `HEADING_SIZE_RATIO` × the body size, whose style key (as a centred
heading) is the key of an unlabelled heading candidate of the book, becomes a heading candidate. Only in a book without a
usable outline: with one, W-54 finds such titles by their entries and cuts a block holding two.
*Origin:* W-702 does this only under a label. *Why:* centred chapter titles that broke over two
lines were verse (S9's centred rows); those on one line were headings; half the chapters were
missing from the contents.
*(Changed in WP-GC)* Rows that all start at one x are tried as a head set flush when no centred
heading has their style, and a title that opens with its section number may have more rows (W-1771).

**W-1770 Addresses name no section.** *(New in WP-GC; S14 `addressLines`, W-56.)* A web or mail
address on a line of its own is not a heading, and neither are the heading lines stacked with one
in its style (within `STACK_PITCH_EM`): a first page's dates and licence, one sentence a line, the
last of them the licence's address. *Why:* they filled the contents before the first section.
*Could go wrong:* a title on its own that names a mailbox ("Contact team@…") stays a heading.

**W-1777 Names with note marks are the authors.** *(New in WP-GC; S14 `markedNames`, W-56.)* A
heading candidate that reads as a line of person names (`isByline`), two or more of them with a
raised note mark, is a paragraph. *Why:* once W-1769 puts the marks on the names' own line, that
line, larger than the abstract, had a section heading's size. *Could go wrong:* names in scripts
without capitals are not known as names and stay as they were.

**W-1771 Numbered heads that ask, or fill a narrow column.** *(New in WP-GC; S14 `numberedHead`,
`verseTitles`.)* A one-item list set larger than the body is a head though it ends with a question
mark ("2. Which licence to choose?"). A title that opens with its section number may fill more than
`HEADING_MAX_LINES` lines of a narrow column, still within `HEADING_MAX_WORDS` words. Lines set flush
left are one title only when each filled its line: a second line whose first word had room on the
one before is a head of its own, a section's title over its subsection's. So is a line under its
own section number. A flush title with no number must fill `FLUSH_TITLE_SHARE` of the measure: a
label over a label is no title, and nor is the title of a linked page over its web address. *Why:* one question among
numbered heads was missing from the contents. *Could go wrong:* a question in body type stays a list's.

**W-1795 A head repeated in the same words is one style.** *(New in WP-GC; S14 `repeatedHeads`, W-56.)*
A key says whether its line stands centred (W-56), so "Further reading" set over full lines on one
page, and in the middle of a short list on the next, had two. A centred copy of a head whose words
and type are printed elsewhere without centring takes that head's key, when that holds for every
head of the centred style: with one head of its own words it is a level, as a chapter's "References"
beside a section's. The head without centring must be printed twice or more: two lines
alone make no style between them. *Why:* the second style took a
level of its own, and every head of the level under it fell past `MAX_HEADING_LEVELS` and became
plain text. *Could go wrong:* a book
whose only centred heads are one word that is also printed as a side head in the same type gives both
one level.

**W-1796 A float's own numbered caption is no head.** *(New in WP-GC, changed in WP-HN: caption
words of every language S16 knows; S14 `captionHeads`, W-56.)*
Where styles give the levels, a head whose every line is a caption line of one figure or table (S16),
and which opens with a caption word and a number, goes back to the text, and so under its float. It
is judged after the levels are given, so no other head moves. *Why:* bold captions share a style with
real heads; with a level free they entered the contents and left their tables. *Could go wrong:* a
section titled "Table 3 ..." that S16 took for a caption is not in the contents.
*(Changed in WP-IC.)* So does a head that opens with a figure's or table's word and a number where
S16 found no float for it (a chart it did not see, a table whose rows it could not tell): the
contents of reports and articles listed "Figure 4 ..." between the sections. Only where the text
has more heads of other kinds: a book of tables keeps their names in its contents. Nor where S16
took only some of its lines for a caption: demoted, the title stood torn in two.

**W-2136 A vector arrow is an accent on the symbol under it.** *(New in WP-HC; extractor
`math-fonts.ts`, S3 `vectorArrows`, S16 `mathChars`.)* In newtx's maths symbol font (txsys,
256 codes) code 174 is the vector arrow and codes 164 and 165 are the dot and double dot over a
letter (newtxmath.sty declares \vec, \dot and \ddot there; the font's own metrics name the
three codes vec, dotacc and ddotacc). They are read as U+20D7 and the spacing dot and double
dot (which W-12 already puts on their letter); every other code past 127 stays unread, as since
W-2117. TeX draws the arrow just before its letter, so it lands at the end of the word, the
comma or the bracket before it. S3 moves such an arrow onto the first letter after it, in its run
or at the start of the next run when that starts within an em of the run's end; an arrow right
after a single letter stays on it, and one with no letter near after it stays where it is. On a
line with two or more prose words, the display test counts no accent as a sign of its own. *Why:* with the arrow unread, a
sentence with x⃗ in it became a display picture ("We write (x⃗, y⃗) as a shorthand for…"),
and an arrow read as a sign counted twice for its letter. *Could go wrong:* an arrow over a
symbol that is not a letter (a bracket, a digit) moves onto the next letter.
**W-2135 A display's number on a line of its own is no head.** *(New in WP-HC; S14
`equationNumbers`, before every other head rule.)* A head candidate of one line that is only a
number in brackets ("(12)", "(2.3)", "(A.1)", "(4b)"), set no larger than the body (at most 1.1
times its size), starting right of the middle of the text beside it (the block before or after on
its page) and ending within one of its own sizes of where that text ends, is a paragraph. *Why:*
when its display goes to a picture or a paragraph of its own, the number is left alone on its line
at the column's right end, and styles made it a head in the contents. *Could go wrong:* a part
number set apart at the body's size at the right end of a column ("Notes (2)" split from its title)
is text. A number set larger than the body (a series part beside its title) or standing in the
column's middle (a numbered essay or list part) keeps its head.

*(Changed in WP-HC, W-2139.)* The arrow at the end of a word was mostly pdf.js's doing: it gave
the arrow no advance, so its letter landed on the word before. W-2139 now puts the letter back
and the arrow on it at extraction, from where both are drawn; the S3 move is left for arrows
that come through without a width. An arrow after a single letter that already carries a mark
(a dot put on it by W-12: "L̇⃗") stays on it as well; the mark was taken for the letter
(the arrow went onto the next word, "L̇ m⃗it").

**W-2139 Items after a combining mark that has a width go back in place.** *(New in WP-HC;
extraction, `formMarkLag`, a sibling of W-924.)* pdf.js gives a glyph whose Unicode is a
non-spacing mark (\p{Mn}) no advance in its text, though the PDF moves the pen by the glyph's
width. TeX's vector arrow in the maths italic fonts maps to U+20D7 and is half an em wide: it is
drawn, then the pen goes back to draw its letter, so pdf.js puts the letter half an em too far
left, onto the end of the word before it ("each pointx⃗ k" for "each point x⃗k", "space,x⃗ 1, ·
· · x, K⃗" for "space, x⃗1, · · · , x⃗K"). The advance of such a mark is carried as W-924
carries a format mark's, to the next line move, and each later item of the line that starts at
a glyph after it (same start, same first character) is moved right by it. Only marks of the
Inherited script count (the combining accents shared by Latin, Greek and maths, the symbol
marks, and also the Arabic vowel signs and the Vedic marks); most fonts give them no width, so
nothing moves. The mark itself goes onto the glyph drawn under it: when the next visible glyph
(on the line, or after a move to a baseline at most an em lower, as TeX raises an arrow over a
tall letter and starts a symbol of another font) starts from one advance of the mark before it
to half an advance into it (`MARK_OVER_BEFORE`, `MARK_OVER_FROM`), the mark that pdf.js left at
the end of the item before is taken off there and put after the first character of the item
that starts at that glyph ("v⃗Tw⃗" for "v⃗T⃗w", "θ⃗ = 0⃗" for "θ⃗ =⃗ 0", "Whh⃗t−1" for "Wh⃗ht−1").
A mark drawn after its letter has its letter before it, and the next glyph starts past its
advance, so it stays; so does a mark whose middle is over the glyph drawn just before it, on
that glyph's baseline or above it (a word processor's tilde over an "f", then a subscript "t"
moved down under the tilde's end: "f̃t", not "ft̃"). A word space drawn as a glyph between them
breaks that tie: glyph widths can make a word's last letter reach past the space after it, and
the mark after the space is the next word's ("and k̃n", not "and̃ kn"). A mark after a letter of a right-to-left script (Arabic, Hebrew, Syriac,
Thaana, N'Ko: the last letter drawn, across line moves, stops and digits) is left as pdf.js has
it, with no lag and no move: such lines are drawn from their right end, and their vowel signs
already follow their letters (an Arabic book whose tanween has a width was made worse). *Why:* the letter under an arrow lost its word space
and its subscript, and W-2136 then put the arrow on the wrong character. W-92's cap of 25
words on a maths row that joins a display counts a word that starts with a symbol and its mark
with the word before it ("μτ e⃗)dτ" is one word), as the row read before the space came back:
otherwise a long row of a derivation drops out of its display and reads after the next row.
*Could go wrong:* a font that gives a mark a width and draws the next glyph from where pdf.js
thinks the pen is (no step back) would now be set too far right; an item of right-to-left text
whose first character is not its first glyph is not matched and stays where it was; an accent
over an accented letter ("w˜⃗") stays after the inner accent.

**W-769 An outline that nests the chapters under the first is lifted.** *(New in WP-AL; S14
`seriesLift`.)* A child entry whose leading number continues its parent's series (the same
numerals, roman or arabic, and the same stop, one more: "II." under "I.") is the parent's next
sibling, and every child after it moves up with it; applied at every depth. *Origin:* W-54's
outline cleaning. *Why:* a book's bookmarks put "II." to "VII." and the bibliography under "I.";
the contents had one chapter holding all the others.

**W-770 A chapter label, its byline, then its title.** *(New in WP-AL; S14 `joinLabelTitle`,
`labelByline`.)* W-341's outline join skips up to `MAX_BYLINES` byline blocks (W-767) between a
label and its title, and also takes a label that S10 paired with the byline under it (the label
alone becomes the heading, the byline a paragraph). The title may be set in up to `TITLE_BLOCKS`
blocks in a row (a line in large capitals, then the rest); they join while their words reach
`OUTLINE_TITLE_MATCH` against the entry's title, or when the entry's title (three words or more)
opens them: an entry that shortens a long title. The bylines stay, as paragraphs after the
heading. *Origin:* W-341. *Why:* an edited volume set "3", the authors, then the title in two
blocks; the authors were taken as the chapter title, and the title became two heading-like
paragraphs.

*(Changed in WP-AT.)* No count of bylines or title blocks: `MAX_BYLINES` and `TITLE_BLOCKS` (3
each) go. Bylines are skipped while each block on the page is a byline (a volume with four
authors has four lines); title blocks are joined while they stay on the page and within
`LABEL_TITLE_MAX_WORDS`, and the join still needs the entry's title to match. The audit found
the rule changed files of one publisher only, and the counts were that publisher's layout.

**W-771 The printed contents has one entry.** *(New in WP-AL; S18 `contentsTitleOnce`.)* After
W-501, an entry whose target is a heading naming the contents ("Indice", "Contents") or a second
contents block, on the printed contents' page or a page next to it, goes from the contents; its
children move up. The heading stays in the text. *(Same round.)* W-100's contents titles take
"Contenido", "Contenidos", "Tabla de contenido(s)", "Conteúdo" and "Sommario" too. *Origin:*
W-101, W-501. *Why:* the contents page's own title heading (or its running head on the next
page, or a contents that S16 cut into two blocks) gave the contents two "Indice" or "Contents"
entries, one after the other; a Spanish book's "Contenido" was no contents title, so it was a
heading of its own and W-765 found no contents page.

### Quality gate (S17) and giving up

The link check W-110 (in S19) also runs as part of this gate.

**W-83 Text retention.** Count the characters that end up in the EPUB against the characters
extracted minus furniture. If the retention is below `MIN_RETENTION`, give up. *Origin:* new.
*Why:* this catches silent losses from bad column or furniture decisions.
*(Changed in WP-G round 2.)* A list item's label ("1.", "a.", "IV.") counts as kept: the label
leaves the text for the list's own numbering, which the reader shows. *Why:* a numbered script
of short lines measured 0.96 and gave up while every word was in the book (key recall 0.998).

**W-84 Join health.** Count the paragraphs in body chapters that end without sentence punctuation
and are followed by a paragraph starting in lowercase (missed joins). If they exceed
`MAX_BROKEN_JOIN_FRACTION` of paragraphs, give up. *(WP-M: the second test, a median
paragraph over `MAX_MEDIAN_PARA_WORDS` (400) words, never fired on the open dev set and was
removed; the median is still reported.)* *Origin:* new.
*(Changed in paper round.)* Pairs where either paragraph has class `small` or any other class
(captions, references, verse, title page) are not counted, and `MAX_BROKEN_JOIN_FRACTION` is
0.1 (was 0.05): papers with floats and reference lists had many short legitimate fragments, and
0.05 rejected papers that read better than the baseline.

*(Changed in round A.)* A pair split inside a web address (the last token of the first paragraph,
or the first of the second, holds a slash, a query, a % escape, "www.", "http:" or a host
ending) is not counted: a reference list printed from the web breaks its entries mid-URL, which
says nothing about the reading order. Most of the 39 wrong give-ups were not this, but real
reading-order faults in two-column papers (W-117, W-25) and text wrapped around floats (W-34,
W-36), now fixed where they arise; really garbled files (an interleaved hidden copy of the
text, OCR'd magazines and manuals) still give up.

*(Changed in WP-G.)* Only splits that break the reading order count. Not counted:
- a pair where either side is not prose — fewer than two words made only of letters (trailing
  punctuation allowed): a display equation the sentence runs around ("…the points being" /
  "x′ = ct′" / "from which…"), an API signature, an image's file name, an e-mail line. A bare
  number is not exempt: it is a page number left between the halves, and still counts;
- a paragraph that opens with a one-letter label before a capitalised word ("b Breast Center…",
  "cStructural Genomics…"), but not the words "a" or "i": an affiliation or list entry.
Splits at a page break still count (a joiner that missed one leaves a mid-sentence break on
every page; tried and dropped in this round, since it let scanned theses through). The cut
`MAX_BROKEN_JOIN_FRACTION` is unchanged. *Why:* the fraction did not separate the 23 born-digital
wrong give-ups (0.11–0.93) from the 16 judged-right ones (0.10–0.71); what did was what the
counted pairs were. Of the 23, the commonest causes were a hidden text layer (fixed in W-133),
displays between sentence halves, affiliation labels, and real faults (cross-page splits,
footnote markers, verse), which still count.

*(Changed in WP-J.)* Two more kinds of pair are the source's own breaks, not ours, and are not
counted:
- the second paragraph starts at the printed first-line indent (W-36 b, `indented`): the
  printer began a paragraph there, whatever the sentence does (tercets set as paragraphs);
- both paragraphs open on the same lower-case word: entries of a list ("instructor's solutions
  manual for …" on every line of a catalogue).
`MAX_BROKEN_JOIN_FRACTION` is unchanged. *Why:* of the 17 dev quality-joins give-ups, 13 were
our own splits (fixed at the source in W-25, W-36 and W-47) and 2 were these false alarms; a
split sentence between two unindented paragraphs still counts.

*(Changed in WP-G round 2.)* The split fraction says a paragraph break is wrong, not that the
reading order is. The gate now also measures the order itself: two body lines *follow on* in
the PDF when the second is drawn next and sits either just below the first (within 2.5 × its
size, overlapping it across) or a word gap to its right on the same row, at the same size
(15%). A pair is broken when the book does not put the second line's first run right after the
first line's last. W-84 gives up only when the split fraction is over `MAX_BROKEN_JOIN_FRACTION`
*and* more than `ORDER_MAX_BROKEN_FRACTION` (0.03) of the follow-on pairs are broken.
Right-to-left lines are skipped (drawing order is not reading order there). *Why:* of the 9
reading files that gave up on joins, the three theses and a scanned journal kept every line in
order (0.000 to 0.010: missed joins, not reordering) and read with key recall 0.95 to 0.998;
the four that stay given up weave lines (0.05 to 0.52). Clean papers measure 0 to 0.026.

*(Changed in WP-V.)* W-84's order measure is also kept per page (`orderHealth().perPage`), and a
page read out of order is kept as a picture of the page in a second pass (W-450), whether or not
the book gives up.

*Tried and left out in WP-GP:* not counting the cuts beside a displayed formula that says a word or
two ("a = b, with c = d for all n") in a book whose prose lines are all in order. The paper it let
through had its prose in order and its mathematics in pieces: letters missing or wrong, words set
as subscripts, limits and fractions fallen apart. The gate was right about it for a reason it does
not measure. To be tried again once letters and displays in such papers come out right.

**W-85 Structure health.** A book of more than `STRUCTURE_MIN_PAGES` pages with no outline, no
tagged headings and no chapter starts is flagged **low structure**. See Q-09 for whether to give
up or ship with size-only splits. *Origin:* new.

### EPUB assembly (S18)

**W-86 Chapter files.**
- Start a new XHTML file at every chapter start (W-57), at the first chapter after the front
  matter, and around full-page figures.
- Never split at deeper headings.
- A file larger than `MAX_FILE_KB` is split at the boundary closest to its middle, preferring in
  order: a heading, a scene break, a paragraph. No part may be smaller than `MIN_FILE_KB`.
- Footnote asides (W-75) go to the notes file; references and anchors are rewritten after
  splitting.
- *(Changed after KOReader review.)* A printed contents page (W-102) is always a file of its own,
  so the title or imprint matter before it and the text after it start on a new page.

Chapters are the primary split, not every page break. *Why:* Kindle and older readers handle files under about 300 KB well,
and one chapter per file gives accurate reading position.

**W-87 Navigation.**
- **Outline usable (W-14):** build nav.xhtml and toc.ncx from the outline tree, with each entry
  pointing to its matched heading anchor (W-54). Entries that do not resolve are omitted, and
  their children move up a level.
- **Otherwise:** build the nav from h1–h3 headings, using the W-44 labels.
- **Fewer than 2 entries:** build a nav with a single "Start" entry. *(W-2184, new in WP-ID.)* A
  single heading in a later file than the one the text starts in ("References" at a paper's end)
  stays in the menu after "Start".

Where entries point, how they nest and the dead-link check are in W-101 and W-110. Landmarks are
in W-105 and the page list in W-104.

The outline comes first, an automatic contents otherwise (`OUTLINE_MIN_ENTRIES`). *Why:* toc.ncx costs nothing and helps older Kobo
and Kindle firmware.

**W-88 Page markers.** At each PDF page start (W-48), emit an empty page-break marker and list
it in the page list. The markup, labels and placement rules are in W-104. *Origin:* new. *Why:* KOReader can show the original page numbers,
which helps with citations and book clubs.

**W-89 Metadata from the PDF (fallback only).** The caller's metadata always wins (W-97). For a
field the caller did not give, use the PDF as follows, and ignore junk values:
- **Title:** the XMP dc:title, else the Info title, unless it is junk: empty or only punctuation;
  "Untitled", "Document", "Title", "Book" or similar placeholders (case ignored); a file name
  (ends in an extension such as .pdf, .doc, .docx, .odt, .rtf, .indd, .tex, .txt, or has
  underscores and no spaces); starts with "Microsoft Word -", "Microsoft PowerPoint -" or a
  similar application prefix; equals the producer or creator application; or is all digits. If
  junk, use the largest-size text on the first `FRONT_MATTER_PAGES` pages, then the file name
  the caller gave, cleaned (extension dropped, underscores to spaces), then "Untitled".
  *(Changed in X4 round; this part is now implemented.)* The largest text: among body lines
  (not furniture, float text or drop caps, at least 3 letters) on those pages, the largest
  reference size, which must be at least 1.05 × B (an article's title is often only a point
  larger than its body). On the first page where it
  appears, its first line and the lines in the same size (within 5 %) that follow it, each
  within 2 × size of the one before, at most 3, are the title; a line ending in "-" joins the
  next without a space. More than 30 words is not a title. When nothing is that large, the first
  usable line of the first page with text, if it is at least 0.95 × B and all capitals or all
  bold, starts the run instead, with the lines that share its size and style (an article's
  title set in body-size capitals).
- **Author:** XMP dc:creator, else the Info author, unless it is junk: "Administrator", "admin",
  "user", "owner", "unknown", the producer, an email address, or a single lowercase token with
  digits (a login name). If junk, leave the authors empty; do not guess from page text.
- **Language:** see W-100.
- **Identifier:** see W-98 (the UUID) and W-99 (ISBN discovery).
- **Date / publisher / subjects:** XMP only (dc:date, dc:publisher, dc:subject). The Info
  CreationDate is the file's date, not the book's, and is never used as the publication date.
- **Description:** XMP dc:description only when it is longer than 40 characters and not equal
  to the title.
- Remove the subset and producer cruft from all fields, and trim and collapse whitespace.

*Origin:* new; neither spec covers metadata. *Why:* the library view on every reader depends on
title, author and language. Language also selects the hyphenation and stop-word behaviour.

**W-1990 The title is the one the pages print.** *(New in WP-HA; `stages/book-details.ts`;
refines W-89.)* The PDF's title is often the typesetter's name for the job, a journal's or a
template's name, or text stored wrongly.
- *Repairs, for every text field:* character references are read ("&#x2084;" is "₄"), UTF-8 stored as
  Latin-1 is read back, object marks and soft hyphens go, and a value stored twice in a row (one
  copy per language) counts once, when it has at least three words.
- *Junk, beside W-89's list:* a job name (ends in a page range "1..28", in a typesetting, drawing
  or slide program's extension, or in "Layout 1"), and the whole title being the name of a part or
  kind of document ("References", "Contents", "Original article"…, in several languages).
- *Check:* when a printed title was found, the PDF's title must have at least half of its words
  (three letters or more) on the first `FRONT_MATTER_PAGES` pages; else the printed one is used.
  Fewer than `PROOF_LETTERS` letters there, a script without spaces, or a title in another script
  than the pages prove nothing; nor does a printed title that is a part of the PDF's, or has fewer
  than three words.
- *The printed title, whole:* W-89's search still says where it starts. It stops at three lines, and
  at a side column's line that falls between two. The title goes on, up and down, over lines of
  its size and weight (from 1.5 × the body size on, of any weight) that overlap it sideways, each at most 1.25 × the last pitch away (1.6 × its
  size for the first), so a second title in another language, set further off, is not joined.
  A title beside it on the same rows (a page of abstracts) is left out. When the largest text is the
  name of a part, a publisher's or university's name, a sentence of 25 words or more (a dedication), or
  the masthead of a periodical the page cites itself by ("Boats 2008, 9:19"), the search runs again
  without it, and takes only text of at least 1.4 × the body size. After a part's name that is not on
  the first page ("Contents") it looks only at the pages before; after a university's or publisher's
  name, only at smaller text, as a title page set all in one size doesn't tell which line is the
  title. A title whose capitals lie as separate pieces of its size inside its lines can't be read as
  a line and is not used. A colon or comma at the end is left off.
- The search that marks title lines in the text (W-56) is not changed, so the chapters are the same.

*Why:* it is the name in the library. *Risk:* a cover that prints only a short form of the title
beside a different text; then half the words are usually still on the next pages.

**W-1991 Authors are people the pages name.** *(New in WP-HA; refines W-89.)* Names repeated in
the field count once. A comma list comes apart when every part is a name of two to five words with
no word of an organisation in it; two parts only when the page prints both and does not print
them as one name turned round ("Family, Given"). Placeholders ("Firstname Lastname", "Windows
User"), a sentence, a single lower-case word and, when the first pages hold `PROOF_LETTERS`
letters of the name's script, a name with no word (three letters or more) printed there, nor whole
on a line of a later page, are dropped. First pages of which more than half are pictures (a scanned
book behind a library's notice) prove nothing, and a public body's name (ministry, agency,
foundation) always stays, whole. A full name
(two words or more, the first and last with a capital) is dropped only from a paper with a DOI of its own or a
thesis, whose pages always name their authors; any other document may name nobody, and keeps it.
Accents don't count, and a body's initials count as printed when the first pages print its name in
full. Names are still
never taken from the page text.

**W-1992 Language tags, and whose number it is.** *(New in WP-HA; refines W-98 to W-100.)* The
PDF's language is written in its standard form ("EN" is `en`, the old `iw` is `he`); what is no tag
("English") is ignored. ISBN discovery (W-99) does not read lines of a reference list: the blocks
under a references heading up to the next heading of its level, and the entries W-1060 marked. An ISBN alone on its
row, outside an entry, still counts: a catalogue card often follows the list without a heading. On such a
page the words of the list still help to tell a copyright page. The
document's own DOI becomes an identifier: the one in its XMP (`prism:doi`, `crossmark:doi`,
`pdfx:doi`), else the only one the first page prints, running lines included, outside the
references, on a line with at most `DOI_LINE_CHARS` other characters. A number still to be filled
in ("xxxx", "nnnnnnn"), or cut after the journal's ISSN, is none. Two different ones on the page: none is taken.

**W-1993 A narrowed table keeps every link target.** *(New in WP-HA; `packages/epub-narrow`,
`src/tables.ts` `keepIds`, `src/index.ts`.)* When a table becomes row blocks or is unwrapped, the id
of a row, of a section of rows or of an empty cell moves to the block of its row, or to a mark at
the start of that block's first line. A book narrowed a second time comes back unchanged: what an
earlier run's stylesheet holds is not added again.

**W-90 Stylesheet.** Ship one small CSS file that follows the minimal CSS policy in W-106: body
paragraphs get no indent, margin, size, font or line height from us, and only the semantic
classes are styled. Whether the book was indented or spaced (W-29) affects paragraph detection
only, not the output CSS. *Origin:* new. *Why:* readers override most typography, so minimal CSS
survives best, and the reader's own settings should win.

**W-91 Give up: scanned books.** Give up, keeping the PDF, when image-only or scanned-with-OCR
pages (W-01) make up more than `SCAN_PAGE_MAX_FRACTION` of the text-bearing pages. *Origin:* new. *Why:* OCR text quality is unknown, and the PDF is
the faithful version. See Q-07.
*(Changed in round A.)* An image-only page that draws its text (a slide's title over its photo,
a plate's caption in a born-digital book) is not counted as scanned; see W-01.

*(Changed in WP-FI.)* When a scan includes a separate text layer, explain
the risk of lost or reordered words. For W-92, mention replacement characters
only if they alone exceed the existing limit.

**W-92 Give up: garbled text, maths, vertical writing.** Give up when any of these holds:
- garble characters exceed `GARBLE_MAX_FRACTION`, or letters make up less than
  `MIN_LETTER_FRACTION` of non-space characters (W-02);
- more than `MATH_PAGE_MAX_FRACTION` of pages are maths-heavy, meaning their maths-font or
  maths-symbol characters exceed `MATH_CHAR_PAGE_FRACTION` (W-03);
- more than 10 % of text is vertical.

Below the maths threshold, a **display equation** is rendered as a snapshot image when a renderer
is available, and otherwise left as text in its own paragraph. A display equation is an isolated
centred line where more than 30 % of characters are in maths fonts. *Origin:* new.

*(Changed in paper round.)* **Display equations** are float regions (W-114). A row piece is part
of a display when it is inset at least `EQUATION_MIN_INSET_EM` × B from its column's left with
more than `EQUATION_MATH_FRACTION` maths characters, or carries an equation number at the
column's right ("(3)", "(1.2a)", and MathType's "ð3Þ") beside maths or a relation sign. Rows closer
than `EQUATION_JOIN_LP` × LP, and short pieces tucked above or below (limits, denominators,
fraction bars, big integrals), join it; a group is split so each picture holds one number. A box
narrower than 2 B is a stray mark and stays text. The picture is written as
`<div class="equation"><span class="eqno">(n)</span><img/></div>`: the number stays text,
floated right. Inline maths stays text.

*(Changed in X4 round.)*
- The number comes after the picture, in the same block, inline with a 1 em gap and no float:
  `<div class="equation"><img/><span class="eqno">(n)</span></div>`. Readers that ignore
  floats (CrossPoint) showed the number above the picture as a line of its own.
- *(Changed in check round.)* When the crop cannot cut the number off (it sits over the
  display's width, level with a short first row: "PairAcc(p, S)  … (1)" above a long second
  row), the number is masked white in the picture, so "(1)" is shown once, as the text after it.
- A **bridge row** joins a display group too: a row segment with no number, at most 12 words
  and no run of 5 lowercase letters (no prose word), inset at least `EQUATION_MIN_INSET_EM` × B
  and narrower than 0.9 of its column, within the join gap of the group and also within the
  join gap of, and overlapping horizontally, a display row the group does not hold yet.
  MathType sets a fraction's numerator ("1 b1 1  Li þ Lg  2Migþ Ls") as such a row between a
  radical and the bar; it split one equation into two pictures with the numerator as text
  between them.

*(Changed in X4 round, second pass.)* No prose may show inside an equation's picture:
- **Number split:** before detection, a line ending in "(n)" at least 1 B right of the rest,
  where the rest reads as maths (≥ 10 % maths characters or a relation sign) and has at most 25
  words, is cut in two at the last "(": the number is its own line (a conference paper's (2) and (3) were
  drawn into the picture).
- **Prose veto:** a row piece with at least 3 words of which at least 2 and half are prose words
  (lower case after at most one capital, not a maths operator name such as "log" or "max"), and
  any piece in such a row, never joins a display; a hanging row ("RiRm þ RiRg", a denominator
  under the bottom row) is maths. Pieces drawn inside the group's box, a lone sign just beside it
  and level with it (a big integral S3 kept apart), and a row whose top lies inside the box (the
  last denominator) join it. A mark S5 took for a watermark joins only the display it is level
  with.
- **Citation tail:** a trailing "[14]." or "[3, 5]" on the display's rightmost row stays text
  (linked by W-103), written after the picture in the same block.
- **Marks:** a short run at the end of a prose row that reaches the display (an accent "˜", a
  sub- or superscript, a maths letter) belongs to the picture.
- **Crop:** the picture is drawn from the region's box widened by 1.5 B across and 0.6 B up and
  down (a path-drawn bracket can stand outside the line boxes), then clipped at every prose line,
  kept citation and the region's own number on each side. Clipping uses each line's ink, from
  0.76 em above to 0.22 em below its baseline (a line's box is as tall as its font's tallest
  glyph), plus 5 % for anti-aliasing, never past the region's centre. Another region's lines
  stop the widening only, never inside this region's own ink. A stray scrap of at most 2
  characters is no obstacle.
- **Mask and trim:** prose still inside the crop (inline maths rows the display surrounds) is
  painted white, except where the region's own glyphs are; then the picture is cut to its ink
  (any channel below 235) plus `FLOAT_PAD_PT`. The em width follows the cut box.
*Why:* a display's picture showed the line of prose above it and the citation after it, and the
reader saw the same text twice.

*(Changed in X4 round, third pass.)* No other display's ink, no prose word and no empty sliver
in a picture:
- **Prose rows:** a row is followed through level pieces (baselines within half an em of each
  other, or one piece inside a lone big sign's middle 60 %) that adjoin within 1.5 B. The row is
  prose when a piece passes the prose veto, or when it starts at the column's left edge and has
  at least 2 prose words of 3 letters or more (variables such as "mi", and Greek, are not
  words). *(Fourth pass.)* That second test also needs the text to run on past the piece
  (a prose word to its right, or a row reaching within 1 B of the column's right edge); a piece
  with prose words of its own is text either way. A short row that ends in a formula (an
  algorithm step, "3: Compute L2 norm: N2(∆) ← ‖∆i‖2") keeps the formula as a picture, and so
  does an inline root or fraction set in a gap of such a row: as text its stacked parts came
  out as stray lines ("√", "C 2 ln(1.25/δ)"). A piece of a text row a full row (1 B) under or
  over a display's other rows (the last word of a footnote line put in the display's segment)
  leaves the display instead of making it a line of text.
- **Growing:** a short piece (at most 6 characters, or at most 6 words of maths touching the
  box) inside the box's width joins, unless it is in a prose row. So does a maths row with no
  number, at most 25 words and over `EQUATION_MATH_FRACTION` maths that overlaps the box's rows
  by 0.3 of the smaller height, or is set in from the column's left by 0.5 B and is at most 0.9
  of the column wide. A display counts as narrow when it is at most 0.9 of the column, or set in
  and ending 0.5 B before the column's right edge. *(Fourth pass.)* The overlap is measured
  against each row already in the group, not their union. A numbered row of at most 24
  characters and no prose word, set flush with the column (a left-hand side, "PairAcc(p, S)
  (1)"), joins as a display when a display starts within the join gap under it whose leftmost
  piece level with it (its middle within the display's rows, or 1.5 B under them) starts to the
  right with a relation sign (= < > ≤ ≥ ≈ ∼ ≡); the number goes with the picture. Without it the
  left-hand side and the number stayed a line of text over a picture that opened with "=".
- **Closing marks:** a punctuation-only piece just after the end of a prose line on its baseline
  closes that line and stays text.
- **Slivers:** a display without a number less than 1 B tall, all of whose lines are small
  type (W-28a; *changed in WP-M*, was under 0.8 B), is a stray script, not a display. A display whose every line a later display took
  is dropped; its number goes with its lines to that display. No empty picture is made.
- **Hanging scripts:** a script-size line (under 0.8 B) of a display whose top is above the
  previous display's bottom (or within 0.5 B under its last row's baseline), under that
  display's extent, and whose baseline is nearer that last row than the next display's first
  row, is a limit of the display above ("γ" under "∫dΓ").
- **Mark lines:** a line S5 took for a watermark whose runs sit on different baselines (0.3 em
  apart) is split into one line per run, so each joins the display it is level with.
- **Masking other displays:** the mask also covers other regions' lines inside the crop:
  from 1.1 em above to 0.45 em below their baseline, and for a line holding a big operator
  (∫ ∑ ∏ ∮ ⋃ ⋂) from 1.6 em above to 0.7 em below, widened by 0.5 em each side (a slanted
  integral overhangs its advance). A lone big sign (one or two characters, its box taller than
  1.6 em, not a letter, bracket or bar) is masked, and kept, by its whole line box.
- **Kept glyphs:** what is kept from the mask is each of the region's own runs' ink box (0.85 em
  above to 0.25 em below its baseline), run by run, so the gaps between runs are masked.
- **Numbers beside:** a line level with one of the region's own rows (baselines within 0.3 em)
  clips the crop's side, never its top: a tall display's first-row number cut its first row off.
*Why:* the audit of the paper corpus found 11 pictures showing prose or the next display's
integral, one empty picture, and lone scripts drawn as pictures of their own.

*(Changed in WP-E.)* **Ink that touches the display.** After a display's box is made, every
line left free whose ink (0.76 em above to 0.22 em below its baseline, the crop's measure)
overlaps the ink of one of the display's own runs by more than 0.05 em both ways is the
display's: a piece of maths that is not text (no prose words, not in a prose row, not a closing
mark, not an equation number) joins it, and the test runs again with it. A text line that
touches it (a prose or caption line of two or more 3-letter words, or any line of a prose row)
means the display was an inline script lifted out of the text: a display with no number is then
not made and its lines stay text; *(WP-E)* a small-type piece of it alone on its baseline (the
"2" of "∆i²" over the "∆i" piece) goes back onto the full-size piece it rides on, as a
superscript or subscript (over or under that piece's end, less than its size from its baseline),
so the text keeps it in place rather than as a paragraph of its own. The pieces of the display's
own row that follow it within 1 em ("(1.3) mdt + …", the display, "∂Ω x × …", cut apart by a big
sign set on a baseline of its own) join it. A line goes into one display only, the first that holds it,
so a piece reaching into the next group is not drawn twice. On the 42 dev files with
"bleed: equation" findings, the findings fell from 151 to 16.

*(Changed in fix round.)* A number on a row of its own beside the display (a few points under
the maths' baseline, set level with a fraction: MathType's "ð14Þ" beside
"fsw < fr < 5fsw/6"), right of the display and inside the column, counts as its number, so the
display is found and the number is not left in the text as "ð14Þ".

When a renderer is available the maths give-up is decided **after** float detection, counting
only text outside floats: a page is maths-heavy when its maths share exceeds
`MATH_CHAR_PAGE_FRACTION` × 3 (inline maths in a paper's prose; changed in WP-Q, below: only
maths outside sentences, against `MATH_CHAR_PAGE_FRACTION`), and the book gives up when more
than `MATH_PAGE_MAX_FRACTION` of text pages are. Without a renderer the original test applies.
Scanned and garbled PDFs still give up through the garble, letter and retention tests.

*Note for later (round A, tried and reverted).* Counting only **stacked** maths (two
script-size pieces, under 0.9 B, over each other with baselines 0.3–1.0 B apart: a subscript
under a superscript, limits on a sum, an inline fraction) and giving up past 5 stacks per 1000
characters on over 25% of text pages let 7 of the 15 maths papers of the open dev set convert, but 6 of
them read badly: inline scripts became small pictures and formulas came out garbled. A bad
EPUB is worse than keeping the PDF, so the test above stands until inline maths is set as
text well.

*(Changed in language round.)* W-121 runs first; vertical text now includes stacked upright CJK
glyphs (W-03).

*(WP-G.)* The five vertical-writing give-ups on the open dev set were not vertical writing:
four papers with landscape tables set sideways and a book drawn turned. W-04 now reads such
pages turned back, so their text is upright and this test no longer sees it. The maths test is
unchanged: on the 16 maths give-ups the W-114 recount still left 16–64 % of text pages heavy
with inline maths (preprints, a thesis), and inline maths is not yet set as text well.

*(Changed in WP-Q.)* The recount after float detection counts only maths **outside a
sentence**. A body line whose text-font runs (not maths fonts) hold at least two prose words
(letters only, two or more) is a sentence: its inline maths now reads as text, with scripts kept
as sub- and superscripts (S11) and maths letters mapped (W-123), however dense the symbols are.
The maths characters (W-03's strict signals) of every other line count: that line is maths
standing alone, a display or a piece of one (a sum's limits, an integral's bound, "k=0" under
"Σ" drawn as "X") the crop path missed, and it reads wrong. A page is maths-heavy when those
exceed `MATH_CHAR_PAGE_FRACTION` of its characters (the same share as the pre-float test; the ×3
factor `MATH_INLINE_FACTOR` is removed), and the book gives up past `MATH_PAGE_MAX_FRACTION` of
text pages, as before. On the dev set this converted 11 of the 16 maths give-ups; the 5 left
give up on pages of display pieces set as text (sum limits in the prose, unsplit derivations).

*(Changed in WP-Q.)* A row runs on within its own column only (the prose veto, X4 round): a
piece across the column gutter (under 1.5 B) is not in the row. A display's number at the left
column's right edge read as part of the right column's sentence, so the display lost its
left-hand side ("α = min", eq. 23) and its number to the text, and the picture drew them too.
Two pieces are in one column when both lie inside the frame of either (± 1 B); the frames found
from each piece's centre differ inside one column, and asking for equal frames took an inline
binomial out of its sentence ("into (n−2 k−1) w(G), we obtain") and drew it with the words.

*(Changed in WP-Q.)* W-80 placement: a block left of a display is in the display's column also
when it lies wholly above or below it (not beside it), with no column starting between them.
"Then for all α > 0," under a centred display (28) and above (29) ended left of both and was
wider than its gap to them, so it was in no column: both displays went after it and the next
paragraph, out of their sentences.

*(New in WP-Q.)* A display takes in the short wordless maths pieces the row grouping left out: at
most 4 characters, no run of two letters in a text font, small or all maths, inside its box or
touching its top or bottom (± 0.3 B) and within its width ± 1 B, repeated while it grows. A
limit "k ≥ 1" under a sum and the scripts "i", "N" just past a bracket's end were left as text
beside the picture (23052, eq. C.18). Not a piece on a line of words outside the display (sharing
over half its height, within 1 B): the inline integral of the sentence under a display (a maths paper).

*(New in WP-Q.)* Two displays side by side are one: sharing a row (their boxes overlap over half
the shorter's height), under 1.5 B apart (the row gap above) and together inside one column
(± 1 B), they make one picture, unless both are numbered. A left-hand side found apart from the
binomial on its right ("m(Fk(G)) =") was its own picture, written after the other, so the
equation read backwards; a display wider than the column test allows came out in three pieces
with "−1 =" between them as text.

*(Changed in WP-V.)* When only a minority of the pages with text are garbled, or the letter share
fails only because of them, those pages are kept as pictures and the book converts (W-450). The
maths and vertical tests then count only the other pages.

*(Changed in WP-BK.)* The letter share is taken over the characters that belong to a script:
decimal digits (`\p{Nd}`, in any script) and dot leaders (a run of three or more of one of . … ·
‥ ․, set close or with single spaces between) count as neither letters nor non-letters. A
statistics yearbook in Chinese, an index of Japanese tables with leaders to page numbers, a
paper's data tables and a manual's part lists gave up as garbled while every letter was right:
their letter share of all characters was 0.35 to 0.58, of the scripted ones 0.62 to 0.92.
Symbols, punctuation and garble still count against the share. A book with too little scripted text to
judge by, under W-01's `MIN_TEXT_CHARS` a text page on average, keeps the share over all its
characters: a run of pictures with a page number on each and a short masthead had given up as
garbled only through its digits, and with them left out would have come out as pictures with
none of their text.

**W-121 Give up: broken text layer.** *(New in language round.)* Some PDFs have text that maps
to Unicode but is wrong, so W-02 does not see it. Give up with code `broken-text` and the message
"The PDF's text layer is broken (*why*), so the text would come out wrong." when, over the whole
book:
- **matra order:** there are at least `BROKEN_MIN_CHARS` Devanagari characters and more than
  `BROKEN_MATRA_PER_1K` vowel signs or viramas per 1000 of them do not follow a consonant
  (W-03). Old Word and Chromium exports store visual order ("ि" before its consonant); good PDFs
  have 0–0.5 per 1000. *why* = "its fonts map Devanagari vowel signs twice or out of order".
  *(Changed in WP-L2.)* Only the message: in the Hindi give-ups of the multilingual set the
  fonts map a consonant glyph to the consonant with its vowel sign and then the sign's own glyph
  again ("काा मूूल्य", "रि�पोोर्ट", U+FFFD for unmapped pieces), not visual order. Repairing that
  needs a glyph-level rule (drop a glyph that repeats the sign its predecessor's map ends in);
  the gate stands until then;
- **legacy font:** the PDF's /Lang (or XMP dc:language) names a language not written in Latin
  (Hindi, Marathi, Nepali, Sanskrit, Bengali, Tamil, Arabic, Persian, Urdu, Hebrew, Russian,
  Chinese, Japanese, Korean, Thai and the like), yet at least `BROKEN_MIN_CHARS` letters are Latin,
  more than `LEGACY_LATIN_MIN_FRACTION` of all letters are Latin, and more than
  `LEGACY_ODD_WORD_MIN_FRACTION` of Latin words are odd (W-03). This is a legacy 8-bit font
  (Kruti Dev and the like) whose Latin codes draw another script. *why* = "a legacy font draws
  the letters at Latin code points";
- **zero width:** more than `ZERO_WIDTH_LETTERS_PER_1K` letters per 1000 have zero advance width
  (W-03). Shapers that draw Arabic dots and marks as separate glyphs map them to letters, which
  duplicates or scrambles them. Good books have at most 2.3 per 1000. *why* = "its fonts map
  dots and parts of letters as letters of their own".
*(Changed in WP-L3.)* The same orphan-sign test runs for Bengali and Tamil (W-157), and the
Devanagari count is taken after W-157 has removed the doubled signs.

*Origin:* new. *Why:* these PDFs give fluent-looking but wrong text in every converter, and the
original PDF reads correctly.

*(Changed in WP-M.)* The after-float maths count leaves out a line that runs on in a paragraph:
one that fills its column frame (left within `RUN_ON_LEFT_EM`, right within `RUN_ON_RIGHT_EM` of
the frame's) with a sentence that starts at the frame's left just above or below it in its
column (within `RUN_ON_PITCH_LP` line pitches). *Why:* justified lines of inline maths with one
prose word ("space U = Hᵏ(T³, ℝ), Y₀ = φ(·), …") read as text, but counted as stray maths; a
display stands apart, centred or indented. A preprint that gave up no longer does.

*(Changed in WP-M.)* When the test asks whether a display touches a line of text (so that the
"display" is really an inline formula's scripts and stays text), it leaves out the display's
hanging signs (W-11). *Why:* such a sign is a display's own, never an inline formula's script,
and 0.76 em over its baseline is ink it does not have. Before WP-M, S5 took most lone big
brackets for marks, and they joined the picture only after this test. Once W-11 put a bracket
on its row, its glyph box reached up to the line above ("M₀ = M₀(K₁) ∈ ℕ such that") and the
whole display came out as text (a maths paper).

*(Changed in WP-V.)* When the broken text sits on fewer than `PICTURED_PAGES_MAX_FRACTION` of the
pages with text and the other pages pass, the book no longer gives up: those pages are kept as
pictures of the page (W-450). With no renderer it gives up as before.

**W-93 Give up: unsupported layouts and inputs.** *(WP-M: the two layout give-ups, column
validation failing on more than `LAYOUT_FAIL_MAX_FRACTION` (0.25) of text pages and more than
`MAX_REGIONS_PER_PAGE` (6) regions a page, were never built; the limits were removed.)* Give up
when a pre-built-lines extractor (§1.3) supplies no line boxes or font names.
*Origin:* new. *Why:* these documents read better as PDFs.

*(Changed in round A.)* Give up on a **slide deck** (code `slides`), before the other give-ups:
at least `SLIDE_MIN_PAGES` pages, every page the same landscape size, a median of at most
`SLIDE_MAX_WORDS` words per page, and median text size at least `SLIDE_MIN_TEXT_SIZE` of the
page's height; and either a presentation program as Producer or Creator (PowerPoint, Keynote,
Impress, Google Slides, Beamer), or a screen shape (4:3, 16:10 or 16:9 within
`SLIDE_ASPECT_TOL`) with a title (largest type over `SLIDE_TITLE_RATIO` × the page's median) on
at least `SLIDE_MIN_TITLED` of the pages with text. A landscape report has a page of words; a
landscape book has no screen shape or titles and no presentation program. *Why:* slides are not
reading material; the deck is better kept as it was made.

*(Changed in WP-FN.)* A deck can be a photo journal. Require more than
half the pages to have a single non-mask image covering at least 55% of
the page and one to three caption lines above it. Keep short labels
within the rendered photograph so that arrows still point to their subjects.
Reject rotated pages as evidence, text on backgrounds, images extending
off the page and text extending beyond the picture below its caption.
Keep the existing book and text-layer refusals.

Render the composed region at a scale of 1600 pixels per page width.
Make the caption a heading. On other pages keep short visual panels
whole and reflow passages of at least four lines in reading order.
Join each key and value on a shared baseline. A hanging bullet can wrap
at a slightly wider pitch. Keep a separate illustration when it occupies
more than one twelfth of a prose page and clears all text. With overlapping
artwork, retain a view of the original page alongside the text.
Stop if rendering fails or accumulated image data exceeds 64 MiB.
Record picture bounds, text inside pictures, links and physical page markers.

**W-94 Fail closed.** Any exception, timeout (more than `MAX_SECONDS_PER_PAGE` × pages) or memory
error ends the run with "keep the PDF" and a reason code. Do not ship a partial EPUB. *Origin:*
new.
*(Changed in round A.)* The budget is `MAX_SECONDS_PER_PAGE` × max(pages, `MIN_BUDGET_PAGES` = 20)
of CPU time where the runtime reports it (`process.cpuUsage`), else of wall time; and the wall
clock is capped at `WALL_CAP_FACTOR` (4) × the budget against runaway input. All 8 timeouts in
the dev-set run were 5–13 s of wall time on a loaded machine for files that convert in seconds.
`MAX_SECONDS_PER_PAGE` is 1 (was 0.5): CPU time counts every thread (the collector too), so it
can run ahead of the wall clock.
*(Changed in WP-CM.)* When W-450 would picture pages read out of order but the first pass has
spent its budget, the book says so: a `page-picture-skipped` warning in the report (not in the
EPUB) counts the pages left as text, so budget hits that cost quality can be counted. Over the
open sets, the books that took longest spent their time in pdf.js (drawing regions, decoding and
colour-converting pictures, also during extraction, where the pixels are not used), not in
repeated or quadratic work of the converter's own; W-1256 and W-1257 remove what was repeated.
*(Changed in WP-CU.)* Where no CPU time is reported (a browser), the budget is the wall-clock
cap itself, four times the CPU budget (W-1280); an exception's warning in the report
starts with its name and message (W-1281). *(Changed in WP-CW.)* There it is no longer a budget
per page but one long cap, an hour of wall time by default (W-1280).
*(Changed in WP-CY.)* The figure stage checks the hard cap, before each page's pictures and each
float (W-1283); before, no limit was checked in that stage, which a picture book could spend
most of its time in. The CPU budget is still not checked there.
*(Changed in WP-GP.)* There is no CPU budget and no budget per page any more: one cap, an hour of
wall time by default, wherever the converter runs, and time chooses nothing about the book
(W-1880).

**W-1880 One long cap, the same everywhere.** *(New in WP-GP; `timeCapPassed` in `src/index.ts`;
changes W-94, W-450, W-1280 and W-1283.)* A conversion gives up with `timeout` after `wallCapMs`
of wall time, by default `WALL_CAP_MS` (an hour), counted from its start over all its passes, in
a browser and in Node alike. Time decides nothing else: pages read out of order are always
converted again as pictures (W-450), a second pass that runs out of time ends the conversion, and
so does a figure, a slide or a poster left undrawn. *Origin:* new. *Why:* the CPU budget of a second a
page refused books that would have finished: a paper of 15 pages of dense drawings needs 20 to 22 s
on one machine, just under or over its 20 s, and 10 s on another, so the same PDF was a book for
one person and "took too long" for the next. Past the budget, a book with scrambled pages also
kept them as scrambled text on a slow machine and as pictures on a fast one. A host that
has less than an hour to give stops the process itself or passes a shorter cap. *How it could go
wrong:* a document that would never finish holds a command-line run for an hour (`wallCapMs` or
Ctrl-C ends it); a stage that never returns is not interrupted, as before.

**W-95 Explain the decision.** Record, per book, which sources were used (tags, outline,
geometry), how many pages fell into each kind, how many rules fired, and any give-up reason.
This goes into the conversion report (W-111), which the trial's debug view reads. *Origin:* new. *Why:* the trial depends on comparing
decisions, not just outputs.

**W-96 Determinism.** The same input (PDF bytes plus caller metadata and options) must always
give byte-identical EPUB output: sort ties by position, then by original index, and use no
time-dependent values. The UUID is derived from a hash of the file, and `dcterms:modified`
follows W-98, never the clock. ZIP entries use a fixed timestamp and a fixed order. The
report's timings (W-111) are the only values allowed to vary, and they are not in the EPUB. *Origin:* new. *Why:* this makes fixtures and diffs meaningful.

### S19 Book-level extras

These rules add what a reader expects from a well-made EPUB beyond the rebuilt text. Each one
names the stage it hooks into. Earlier rules that touch the same topic point here.

#### Metadata

**W-97 Caller metadata and precedence.** *(S4, used in S18.)* The caller may pass
`metadata` with any of these fields:
- `title`, and optionally `titleSort` and `subtitle`;
- `authors`: a list of `{ name, sortName?, role? }`, where `role` is a MARC relator code
  (`aut` author, `edt` editor, `trl` translator, `ill` illustrator, and so on; default `aut`);
- `series`: `{ name, index? }`, where `index` is a number and may be fractional (2.5);
- `identifiers`: a list of `{ scheme, value }`, for example `isbn`, `doi`, `asin`, `uuid`;
  `isbn` alone is accepted as a shorthand;
- `description` (plain text), `publisher`, `published` (a date as YYYY, YYYY-MM or
  YYYY-MM-DD), `language` (a BCP 47 tag), `subjects` (a list of strings), `rights`;
- `cover`: image bytes (JPEG or PNG);
- `fileName`: the original file name, used only as the W-89 title fallback;
- `modified`: a timestamp for `dcterms:modified` (W-98).

Precedence, field by field:
1. a non-empty caller value;
2. the PDF's own metadata, filtered for junk (W-89);
3. what we detect in the book (title from page 1 text, ISBN by W-99, language by W-100);
4. a default (title "Untitled", language `und`, no author).

Lists are never merged across sources: if the caller gives authors, the PDF's author is not
added. An empty string or empty list counts as "not given". Caller values are written as given,
apart from trimming whitespace and escaping; we never "correct" the caller. The report records
the value and source of every field (W-111). *Origin:* new. *Why:* the host app usually knows
the book better than the PDF does (the PDF title is often a file name), and a converter that
overrides the host's data is a nuisance.

**W-98 Writing metadata in the OPF.** *(S18.)* The package document is EPUB 3, written so that
EPUB 2 readers and library managers also understand it:
- **Title:** `dc:title id="title"`, with `meta refines="#title" property="title-type"` = `main`,
  and `file-as` when `titleSort` is given. A `subtitle` is a second `dc:title` with
  `title-type` = `subtitle`.
- **Authors:** one `dc:creator id="creator-N"` per author, in the caller's order, each with
  `meta refines` for `role` (scheme `marc:relators`) and, when given, `file-as` = the sort name.
  We do not invent sort names. Editors, translators and illustrators are also `dc:creator`
  with their role, since many readers show only creators.
- **Series:** `meta property="belongs-to-collection" id="series"` with `collection-type` =
  `series` and, when an index is given, `group-position` = the index. Also write the widely
  used legacy pair `meta name="calibre:series"` and `meta name="calibre:series_index"` (index
  written as given, "2" or "2.5"; default 1), which several library managers and reading apps read.
- **Identifiers:** the package's unique identifier is `dc:identifier id="pub-id"` =
  `urn:uuid:` + the W-96 hash UUID. It never changes, even when metadata is updated later
  (W-113), because readers key reading positions on it. Each other identifier is a further
  `dc:identifier`: ISBNs as `urn:isbn:` + the ISBN-13 digits, DOIs as `urn:doi:`, others as
  `scheme:value`. A print ISBN found by W-99 goes into `dc:source` instead (W-99).
- **Others:** `dc:description`, `dc:publisher`, `dc:date` (the publication date, as given),
  `dc:language` (W-100), one `dc:subject` per subject, `dc:rights`.
- **Modified:** `dcterms:modified` is the caller's `modified`, else the PDF's ModDate, else
  `2000-01-01T00:00:00Z`, always written in the required `CCYY-MM-DDThh:mm:ssZ` form.
- **Cover:** see W-112.

Never write the EPUB 2 attributes `opf:role` or `opf:file-as` in the EPUB 3 package; they fail
EPUBCheck. *Origin:* new; the series convention is a public metadata format, not code. *Why:*
series and series number are what libraries sort by, and readers differ in which form they
read, so we write both.

**W-99 ISBN discovery.** *(S16.)* Only when the caller gave no ISBN:
1. **Where:** the first `ISBN_SCAN_FRONT_PAGES` and last `ISBN_SCAN_BACK_PAGES` text pages, after
   furniture removal. A **copyright page** is one with "©", "Copyright", "All rights reserved"
   or a Library of Congress / British Library cataloguing block.
2. **Pattern:** "ISBN" (optionally "-10", "-13", ":"), then 10 or 13 digits with optional
   hyphens or spaces between them; an ISBN-10 may end in X. A bare 13-digit number starting 978
   or 979, with no "ISBN" label, counts only on a copyright page.
3. **Checksum:** ISBN-10 digits weighted 10 down to 1 (X = 10) must sum to a multiple of 11;
   ISBN-13 digits weighted 1, 3, 1, 3… must sum to a multiple of 10. Anything else is rejected
   and reported as `isbn-bad-checksum`. Convert valid ISBN-10s to ISBN-13 (prefix 978,
   recompute the check digit) and drop duplicates.
4. **Labels:** look on the same line, and the line before, for an edition label. Ebook labels:
   ebook, e-book, eISBN, electronic, digital, EPUB, Kindle, PDF, ebk. Print labels: hardcover,
   hardback, hbk, paperback, pbk, print, cloth, trade, mass market.
5. **Exclude** pages that list `ISBN_LIST_PAGE_MIN` or more different ISBNs ("Also by", catalogue
   and advert pages), and, on the back pages, any ISBN not on a copyright page.
6. **Choose:** an ebook-labelled ISBN, else an unlabelled one, else a print-labelled one; among
   equals, the first in reading order (warn `isbn-ambiguous` when equals differ). An ebook or
   unlabelled choice becomes a `dc:identifier`; a print-only choice becomes
   `dc:source` = `urn:isbn:…`, since it identifies the printed edition this book was made from.

Every candidate, with its page, label, validity and whether it was used, goes into the report
(W-111), so the host app can show it for confirmation rather than trust it silently. *Origin:*
new (replaces the ISBN line of the old W-89). *Why:* an ISBN lets the host fetch a proper cover
and description, but the wrong edition's ISBN, or an advertised book's, is worse than none. See Q-12.

**W-100 Language.** *(S7, before S13.)*
1. The caller's `language` wins.
2. Otherwise detect from body text: take up to `LANG_SAMPLE_WORDS` words from body chapters
   (skipping front matter and notes), case-folded.
   - First decide the script by character counts: Cyrillic, Greek, Hebrew, Arabic, Devanagari,
     Thai, Hangul (→ `ko`), Japanese kana (→ `ja`), Han without kana (→ `zh`).
   - Within Latin and Cyrillic, score each candidate language by the share of tokens found in its
     stop-word list (the 100 most common words). Support at least en, fr, de, es, it, pt, nl,
     sv, da, nb, fi, pl, cs, ro, hu, tr, ru, uk.
   - Accept the top language when its share is at least `LANG_MIN_STOPWORD_FRACTION` and at
     least `LANG_MIN_MARGIN` × the runner-up's. A character-trigram model may break ties.
3. The PDF's catalog /Lang or XMP dc:language is used only when it agrees with the detected
   primary language (so "en-GB" refines "en"), or when detection is inconclusive. PDF /Lang is
   often a word processor's default and is not trusted alone against the text.
4. Otherwise `und`, with a `language-unknown` warning.

Write the result as `dc:language` and as `xml:lang` and `lang` on the root `<html>` of every
XHTML document (chapters, nav, cover, contents page). Passages in another language are not
marked in version 1. Any detection library must be MIT, Apache-2.0, BSD or ISC licensed, and
small; stop-word lists we write ourselves are fine. *Origin:* new (replaces the language line of
the old W-89). *Why:* readers choose hyphenation, fonts and dictionaries by language, and a wrong
language is common in PDFs. See Q-11.

#### Navigation and links

**W-2134 Where the first paragraphs do not tell the language.** *(New in WP-HY; S16 `bookLanguage`; extends
W-100.)* When the first paragraphs hold fewer than `MIN_SAMPLE_LETTERS` letters or decide nothing, the text of the whole book is
read, lists and tables included. If that is a mix, it is judged piece by piece and the book has the language of more than half
of the pieces that tell one. Text in the Arabic script is Urdu or Persian when it has their own letters
(`URDU_MIN_LETTERS`, `PERSIAN_MIN_LETTERS`). Chinese that quotes Japanese is Chinese when "的" is commoner than "の"; Chinese
with many foreign names is judged without them. Finnish, which says with endings what others say with small words, needs
fewer of them when its ä and ö are there. *Why:* lists, tables and verse gave "undefined" or the wrong language, and
then hyphenation, dictionary and voice of the e-reader are wrong. *Origin:* new.

**W-101 Contents (nav) targets and nesting.** *(S18; refines W-87.)*
- **Target:** every nav and NCX entry points at the heading element itself
  (`chapter-3.xhtml#h-12`), with the `id` on the `<h1>`…`<h6>` (or on the merged label + title
  heading of W-44). It never points at a page top or a file without a fragment, except for the
  "Start" entry and the cover. An outline entry with no matching heading points at the anchor
  that W-54 inserted at the target y.
- **Nesting:** from the outline tree when it is usable (W-14); otherwise from heading levels
  (W-56). Levels never skip: an h3 directly under an h1 becomes depth 2. Depth is capped at
  `NAV_MAX_DEPTH`; deeper entries are dropped from the nav (their headings stay in the text).
- **Fallback:** with no usable outline, the nav is built from detected headings h1–h3 (W-87). With
  an outline that misses chapters, chapters found through W-55 are inserted in reading order at
  their level.
- **Labels:** the outline title, cleaned of trailing page numbers, leader dots, soft hyphens and
  line breaks; else the heading text with the W-44 "label: title" form. Empty labels take the
  heading's text, then "Section N".
  *(Changed in X4 round.)* Consecutive outline entries at the same depth that both point at
  title-page text (W-56(6)) are one entry, labelled with both titles, at the first one's target
  ("Frankenstein; or, the Modern Prometheus", not two entries).
- **Order:** entries are in reading order; an outline entry that points backwards is moved to its
  position in the text, with a `nav-reordered` warning.

*Origin:* new. *Why:* a contents link that
lands a page early, or on the previous chapter's last page, is the most visible flaw in converted
books.

*(Changed in check round.)* Every heading the book shows has an entry: a linked printed
contents page gets one ("Contents", or its own title) and the Notes file (W-75) gets "Notes",
each placed in book order, inside the entry whose part of the book holds it (so a "Contents"
under "Front Matter" stays there). Not in a book that has only the "Start" fallback entry.

**W-102 Printed contents page as links.** *(S16; refines W-77.)* For each contents entry
(W-66) on a contents page:
1. **Clean the text:** remove leader dots, the trailing page number, the tab gap and trailing
   spaces. Keep an entry's own numbering ("1. The Storm", "Chapter 3").
2. **Match it to a heading**, using the first that succeeds:
   - (a) the PDF's own link annotation on the entry (W-103), when it lands on or near a heading;
     *(changed after KOReader review)* when several headings are near (a part heading and the
     chapter heading below it), take the one whose title matches the entry best;
   - (b) the printed page number: map it to a PDF page through page labels, or through the W-18
     page-number offset, and take a chapter heading on that page or within `CONTENTS_PAGE_TOL`
     pages after it whose title matches at least loosely (half of `OUTLINE_TITLE_MATCH`);
   - (c) the normalised title with the W-54 matcher (at least `OUTLINE_TITLE_MATCH`).
   When (b) and (c) point at different headings, use (c) and warn `contents-mismatch`.
3. **Count** matched entries. If fewer than `CONTENTS_MATCH_MIN` match, drop the page (W-77).
4. **Otherwise output** the page in its original position as XHTML with a heading "Contents" (or
   the page's own title) and a list of entries, each matched entry being
   `<a href="file#heading-id">cleaned text</a>`. Nesting follows the entries' indent levels (left
   edges clustered within `SAME_LEFT_TOL`). Unmatched entries stay as plain text in the list.
   Page numbers are never shown.

*Origin:* new; extends W-66. *Why:* a printed contents page often carries the author's preferred
chapter titles, and dead page numbers look broken in a reflowed book.

*(Changed in check round.)* One printed contents shows one heading: a contents page that runs
on to the next page joins the one before it (one list, one "Contents" heading, not one per
page), and a "Contents" heading just before the list becomes the list's own title, the list
taking its id (so the outline entry that pointed at the heading still lands), instead of
standing above a second "Contents" heading.

*(Changed in WP-AP.)* W-847: a row with no page number and its lower-case turnover entry below are one entry.

**W-1660 Numbered reference destinations.** A link over a numeric list marker belongs to
that marker. For citations, prefer a unique matching numbered item at the annotation's
target height, including a list continued onto another page. The item carries its own
anchor. A complete figure or table label can name its caption directly. Do not treat a
bare number elsewhere on the page as the reference marker.


**W-1930 A link lands on the text of its own line.** *(New in WP-GV; S18 `homeLists`, `wrapText`,
`wrapAt`; changes W-103.)* A link was placed by its words and the words before them, over the whole
page; when those words were not found (a reference whose number had moved to its marker, a line cut at
a wide gap), the last try was the link's words alone, and "https://doi." took the first address of
the page. Now a link is first looked for only in the text read from the line it lies on, at the
place nearest to where it lies in that line; a short context can go no further from there than
two lines of characters. Elsewhere it needs `OWN_CONTEXT` characters before it, the start of an address
not counted, or words that are themselves the link's address beyond the start that many share, or
as many characters with its own words counted, when they stand only once on the page (a title set in
rows, repeated whole in the citation beside it); else it is dropped: a wrong link is worse than none. After so short a context a number never lands
inside a longer one ("7" after "6" is not in "5679"). Several rectangles over
one address, each longer than the last, fill up one link. A block with no known lines (a figure,
a grid) is searched as before. A run-in heading cut from
a paragraph shares that paragraph's first line, and an item that runs on in the next column takes
its later lines along. *Could go wrong:* text moved off its line by another rule loses its
link.

**W-1931 Link targets a reader can open.** *(New in WP-GV; S18 `openableUrl`.)* Characters that an
address may not hold as they are (square brackets, spaces and quotes after the host) are written
as codes; a validator calls the book invalid otherwise. A byte order mark left inside an address,
also misread as three letters, is taken out. An address with no host, or with a space in
it ("http://Creative Commons"), gives no link; its words stay. A space beside a dot of the host
("https://github. com/") is a slip and goes.

**W-1932 A destination lands on the entry at its height.** *(New in WP-GV; S18 `landedEntry`;
changes W-1330 and W-1660.)* References cut from one paragraph all keep that paragraph's box, a list is
one block, and a list begun on the page before has no box on this one: citations went to a
neighbouring entry, to the top of the list or to the page. The entry is now the paragraph or list
item whose own printed line starts nearest the destination's height, within a line and in its column;
a list item gets its own anchor. A bare number ("[7]") goes to the item that prints it, when that
item stands in the list the destination lies on, on its page, or starts within two lines of it: many
producers set destinations too high. Where the destination has no x and the page has columns, the
link's words choose, or the old answer stays. A figure or heading that the box test found stays, and
so does the answer for a number after "Eq." or "Fig.". The links of notes that found no reference
(W-55 gives those notes up) are placed like any other. *Could go wrong:* a destination set
nearer the entry above than its own goes one entry up.

**W-1933 A printed address is set right from its own link.** *(New in WP-GV; S18
`s18-addresses.ts`.)* An address broken over a line or drawn with wide gaps came out with spaces in it
("https://doi . org / 10 . 1016"), or without the hyphen its line ended in. Where the words under a
web link are the link's own address (the same letters, digits and signs in the same order, or the same
DOI after another resolver's name), the spaces the address does not have are taken out, the
hyphens it has are put back, and a hyphen between two letters that it does not have (a word break,
"em-" / "bed") goes. Letters, digits, signs and other printed hyphens never change; ordinary
words under a link are left alone, also where the address repeats them: the match must hold a "/", or start at the
address's start and have a dot inside, and be `ADDRESS_MIN_CHARS` long. The marks between the pieces of one address are
linked too, as is its own start right before the link ("https://doi." before "org/10.1000/x"), and
pieces of one style become one link. In a table's cells the words stay as printed and only the
links are joined: an address made whole is one long word, for which W-135 could write the table
as row blocks. *Could go wrong:* a link to another
edition of the same address, differing only in hyphens, gives the printed one its hyphens.

**W-1934 An address goes on over a line end.** *(New in WP-GV; S11 `urlContinues`, S12, S13
`endsInAddress`; changes W-40, W-1445 and W-52.)* A DOI printed with no "https://" is an address
too. No space comes in where the next line opens with a mark no sentence opens with, right before a
letter or digit (".118095", "/ncomms10340"), and across a page as across a line. The hyphen
at an address's line end stays where another step of W-52 keeps it, and also between two words of the
book that it does not write as one ("favela-" / "protagoniza"); a break inside a word is joined
("cerve-" / "ceria"). A link's own target decides over both (W-1933). *Could go wrong:* an
unlinked address keeps a word break whose halves are both words, and loses its own hyphen where one
half is a name or a word the book never writes.

**W-1935 A link in a note stays in the note.** *(New in WP-GV; S18 `pageBlocks`, `wrapText`;
changes W-103.)* Notes were left out of the text a link may go on: an address or title linked in a
footnote lost its link, or gave it to the same words in the text above. A link that lies on a line
a note was read from now goes on the words of that note, and on no other note. *Could go
wrong:* nothing known; a note whose lines are not known takes no link, as before.

**W-2090 A note keeps the links in its text.** *(New in WP-HS; S15 `isBackLink`; changes W-72.)*
Every link inside the document that lay in a page's notes was taken for the way back from the note
to its reference, and dropped, because the note's own number does that job. So "See Appendix Table
15" in a note was plain text, as were its citations and section numbers; only web links stayed. A
link in the notes is now the way back only when it starts at a note's start and takes in its
number (at the right in a right-to-left note), or when it lies on no letter or number (an arrow, a
small picture). Every other one is an
ordinary link and is placed as in the text (W-103, W-1935). *Why:* the table a note names can be
thirty pages on, and the reader had to look for it. *Could go wrong:* a way back set on words at the
note's end ("back to text") becomes a link on those words, to the place it names.

**W-2091 An article's notes stand together on its last page.** *(New in WP-HS; S15
`linkFootnotes`; changes W-72.)* In a magazine each article's notes count from 1 and stand at its end,
pages after the numbers they belong to. The search on earlier pages began at the page of the note
before, which for every note but the first is the same page, so only note 1 of an article was found;
too few were, and the whole issue lost its note links (W-73). In a book whose notes count up, two or
more notes that count up on one page, with the first one's number not on that page, are now looked for
as one run: raised numbers only, each after the one before, from the page of the notes before up to
their own. All of them are found or none is linked this way, as a run with a gap is something else
(powers, the marks after authors' names). A run under a reference list's heading is left alone: its
entries stay in their list. So are notes that the PDF's own links lead to, which work as they are, and
a run that is only part of a list: one that opens with another number than 1 or the next after the run
before, or whose next number opens a paragraph or a table's line there or on the next page. An article's numbers are the
nearest ones before its notes. *Why:* the notes of an issue were loose small text, with no way from the
number to the note. *Could go wrong:* raised numbers 1, 2, 3 in this order that are no notes, before a
list of small print with as many entries.

**W-2092 A heading beside the cited entry is not the answer.** *(New in WP-HS; S18 `landedEntry`;
changes W-1932.)* The last entries of a reference list often open a page, with the next heading under
them. The list has its box on the page where it began, so the height found the heading, and W-1932
left a heading alone: "[117]" went to the appendix after the list. When the link's words do not name
the heading found, and an entry within a line of the destination carries them (its number, author or
year), the entry is meant. In some files the destination lies at the page's margin and the list's text
starts two lines' height further right, so no entry stood there and the "References" heading above it
was kept: with no entry at the destination's own place, one that starts up to 3 LP right of it is
taken if the link names it. *Could go wrong:* a link to a heading in other words than its own, with a
paragraph that shares a name with the link a line away.

**W-1661 Multiple links in a pictured panel.** On a single-page handout
require distinct vertical rows and at least two different destinations.
After at most one introductory line, the linked labels must occupy a
continuous majority of the rows. Leave panels containing printed URLs to
the regular picture handling. Wrapped URLs and linked table cells can look
like named resources. Give each complete label its own selectable link
and keep the other lines as context.
A web identifier beside an author name may use that name when the tiny annotation has
no text of its own.

**W-1662 Two labelled panels.** On a single-page handout with a two-part
banner, keep each heading with its column. Require a clear vertical divide
below the banner, a resource panel and an opening title. Leave layouts with
a spanning block below the banner in their original order. Treat the
presentation application's generic title as a placeholder (W-89).

*(Changed in WP-EY.)* W-129 follows a copyright notice that ends in a comma
into the next page's aligned column of small type. Require the article to
occupy the other column and the continuation to open in lower case.

**W-103 PDF link annotations.** *(Read in S4, placed in S12, written in S18.)* Read the link
annotations of every page (pdf.js `getAnnotations`), with their rectangles.
- **Anchor text:** the runs whose boxes overlap the link rectangle by at least
  `LINK_RECT_OVERLAP` of their own area. Links on furniture are dropped with the furniture.
  A link whose rectangle covers no text (an image link) wraps the image.
- **Internal links** (explicit destinations, named destinations, GoTo actions): resolve to a page
  index and a y (XYZ and FitH carry a top; Fit and FitB mean the page top). The target is the
  block containing that y, else the first block whose top is at or below y −
  `LINK_DEST_Y_TOL` × LP on that page, else the page's first block. If the target block is a
  heading, use its id; otherwise give the block a stable id (`b-N`). Hrefs are rewritten after the
  file splits (W-86).
- **External links:** `http:`, `https:` and `mailto:` URIs become `<a href="…">` around the anchor
  text. Other schemes (javascript, file, launch actions, remote GoTo into another file) are dropped
  and the text is kept, with a `link-dropped` count.
- **Footnotes:** an internal link from a marker (superscript or a W-72 token) to a note-zone line
  or a Notes chapter is a note reference, and feeds S15 as its strongest signal (W-72, W-76).
- **Contents entries:** a link from a contents entry feeds W-102(a).
- Never nest links; when two links overlap, the one with the smaller rectangle wins.

*Origin:* new; neither engine keeps PDF links. *Why:* cross-references, footnotes and web links
in the PDF are the author's own, and losing them is a regression from the PDF.

*(Changed in check round.)* A link takes the whole word in the block, not only the part on its
line: a word joined across a line-end hyphen ("[Edit]ing", "[Trans]formers") or a year's letter
("[2024]b") is linked whole. A full stop at the end of the anchor is left out unless it ends a
short abbreviation of 1–3 letters ("et al.", "Fig."): a cited title's or a URL's closing full
stop ends the sentence, not the link.

*(Changed in paper round.)* Anchor runs are cut by UTF-16 offsets into the run text (as pdf.js
reports widths per character), not by code points, so a run with astral characters (maths
letters) is never cut past its end.

*(Changed in link round.)* Links landed a character off ("[2<a>9],</a>", "(1<a>3)</a>") or on
the wrong occurrence ("Aachen<a>,</a> Germany" for the "," of "[5],"), because the anchor took
equal widths for every character of a run and then linked the first match in the block. Now:
- **Widths:** the characters of a run share its width by weight (narrow: spaces, `.,;:'`,
  brackets, `i l j t f r`; wide: capitals, `m w`, CJK), not equally.
- **Snapping:** the picked span drops spaces and `, . ; :` at its edges (a `.` is kept after a
  word, as in "et al."); a closing bracket with no opener in the span takes the opener just
  before it, else is dropped (and the same for an opening one); a cut word or number is made
  whole. So a link is always one whole token ("29", "[29]", "Fig. 3"), never part of one.
- **Occurrence:** the match in the block must follow the same text that comes before the
  anchor on its PDF line (trying all of it, then its last 24, 12 and 6 characters); only when
  none matches is a bare match taken, and then only at word edges, so "1" never links the 1 of
  "COVID-19".

*(Changed in fix round.)* A link whose text is an equation number ("(5)", "5") goes to the
display equation with that number on the destination's page, wherever the destination's point
lies: a publisher's re-set page moves its equations but not its link destinations (a journal linked
"(14)" to the display above it).

*(Changed in WP-K2.)* A table written as text (W-130) is linked like body text: the lines of a
float with a grid are offered to S18, and a link wraps its text in the table's cells and
notes (the `#id` hrefs in cells are rewritten to files like any other). *Why:* a wiki page's
table of milestones lost every link in it (33 of the page's 129 dropped links). Links over a
float drawn as a picture are still dropped, and so are links over pictures S16 left out.

*(Changed in WP-DW, W-1442, W-1443, W-1444, W-1458.)* Links are looked for on every page a block's text is on, never in the caption of the figure they point to, a reference number drops the small word after it, and a link opening a line falls back on its own line's words.

*(Changed in WP-FG.)* A link over a complete equation label including the
kind word and the parenthesized number goes to the unique equation of that
number on the destination page. Keep the geometric target on ambiguity.

**W-104 Page list.** *(S12 for placement, S18 for output; replaces the markup in W-88.)*
- **Marker:** at the start of each PDF page's first block (W-48), emit an empty
  `<span epub:type="pagebreak" role="doc-pagebreak" id="page-N" aria-label="L"/>`, where N is the
  physical page index (1-based, so ids are unique) and L is the label. It contains no text, so
  it is invisible in the flow. When a page starts in the middle of a joined word (a hyphen join
  across the page break), the marker goes before that word, never inside it.
- **Label:** the PDF page label when the PDF has labels; else the number W-18 found on that
  page, extended by its constant offset to pages where the folio is missing (chapter openings);
  else the physical index. Roman labels stay Roman.
- **Pages with no flow content** (the cover, blank pages, a dropped contents page, pages of
  furniture only): their marker goes immediately before the next page's marker, so the list stays
  complete and in order.
- **Lists:** a `<nav epub:type="page-list" hidden="">` in the nav document, and an NCX
  `<pageList>` with one `pageTarget` per marker (type `front` for Roman labels, else `normal`).
  Both list markers in reading order.
- Repeated labels (two "1" pages) are kept on their markers, with a `page-label-repeated`
  warning. *(Changed in check round.)* The lists name each number once: of the pages sharing a
  number (Roman numerals by value, any case), the one with the surest label (PDF label, printed
  folio, offset, index) is listed, the first on a tie. An unnumbered cover no longer reads "1"
  before the real page 1, and an appended licence's "II"–"X" no longer follow page 272.

*Origin:* new. *Why:* readers can show "page 47 of the print edition", which matters for
citations, classes and book clubs.

**W-105 Landmarks and guide.** *(S18.)* Write `<nav epub:type="landmarks" hidden="">` with:
- **cover:** the cover page (W-112), when there is a cover;
- **toc:** the linked printed contents page when W-102 kept one, else the nav document.

No `bodymatter` ("start here") landmark. *(Changed in check round: owner's decision.)* A reader
that honours one skips the cover, title page and front matter on first open, and readers disagree
on whether they honour it; every book now opens at its first page, the same everywhere.

The **body-matter start** (used only for the section types below) is the first chapter start (W-57) that is not front matter. Front matter
is: the cover, title and half-title pages (`title-page` paragraphs, W-56), the copyright page
(W-99), dedication and epigraph pages (short centred pages before the first chapter), the contents
page, and headings matching Contents, Dedication, Acknowledg(e)ments, Epigraph, Also by, Praise
for, Foreword and Preface. Prologue and Introduction are body matter. When chapter 1 sits under a
part heading, the part heading is the start. If no chapter start lies within the first
`BODYMATTER_MAX_FRACTION` of the text, use the first content after the front matter, or the first
file after the cover.

Also write an OPF `<guide>` with `cover` and `toc` references to the same targets (no `text`
reference), for EPUB 2 readers, and set `epub:type="frontmatter"`, `"bodymatter"` or
`"backmatter"` on each chapter file's `<section>`; these mark what a section is and do not move
the reader. *Origin:* new. *Why:* readers find the cover and the contents from their menus. See
Q-14.

#### Styling and text

**W-106 Minimal CSS policy.** *(S18; replaces the detail of W-90.)*
- **Never style body text:** no `font-size`, `font-family`, `line-height`, `text-indent`,
  `text-align: justify`, `margin` or `padding` on `body`, `p`, headings or the default paragraph.
  No colours, no absolute units (px, pt) anywhere except image size limits.
- **Only these semantic classes** are styled, in em or percent:
  - `pre` and nested `code` use a monospace font (WP-FH). Preformatted
    blocks wrap, align left with no first-line indent, and have a thin left
    border and 0.5 em padding on that side.
  - `.center`, `.right` (alignment, W-39);
  - `.small` (`font-size: smaller`) and `.small-caps` (`font-variant: small-caps`);
  - `blockquote` and `.verse` (a left margin in em). *(Changed after KOReader review.)* A verse
    line is `text-indent: -1.5em; padding-left: 1.5em; text-align: left; margin: 0` (a hanging
    indent, never justified or first-line indented by the reader), `.i1`–`.i3` add 1.5 em each,
    and the stanza has a 1 em margin above and below, which is the gap between stanzas;
  - `.dropcap` (`font-size: 1.5em`), the rejoined drop-cap letter (W-107);
  - `.scene` (centred) and `.scene-gap` (blank space, no border, W-70);
  - `figure`, `figcaption`, `img` (`max-width: 100%`, centred figures);
  - footnote `aside` (smaller text; *changed after KOReader review:* no per-note top rule, as
    readers draw their own above in-page notes), `.lbl` and `ol.marked`/`ul.marked`
    (`list-style: none`, W-64), `pre`, `.title-page`, `.heading-like`.
- **No inline `style` attributes,** with one exception: a figure's width as a percentage of its
  region (W-80) may be set on the `<img>`.
- Do not hide footnote asides with CSS; readers that support pop-ups hide them themselves, and
  others should show them (see Q-15).

*(Changed in WP-AU.)* Headings and `.heading-like` get `text-align: left` (W-922).

*Origin:* new. *Why:* the reader's chosen font, size, spacing and margins must win. Converted
books that fix these are the main complaint about converted EPUBs. See Q-13.

**W-107 Drop caps rejoined.** *(S2, with effects in S7–S10; full form of W-10.)*
- **Signals:** at the start of a paragraph, a run of 1 to `DROPCAP_MAX_LETTERS` letters, optionally
  preceded by an opening quote, whose size is at least `DROPCAP_MIN_RATIO` × B, that spans
  `DROPCAP_MIN_LINES` to `DROPCAP_MAX_LINES` following lines vertically and sits to their left
  (its right edge within 1 em of their left edge). A raised initial (top aligned with the first
  line, sitting on its baseline) qualifies too, with no line-span requirement.
- **Join:** glue the letter to the first word of the first spanned line with no space: "T" +
  "he" → "The". If that first word is a small-caps run (W-109), the letter joins it and the run
  keeps its source case and class: "T" + small-caps "HE" → `T<span class="small-caps">HE</span>`.
  An opening quote stays before the letter.
- **Space exception:** keep a space when the letter is itself a one-letter word of the book's
  language ("A", "I", "O" in English), the rest of the line's first word is a word in the book
  lexicon (W-51), and the joined form is not.
- **Effects:** the lines beside the drop cap are treated as starting at the margin, so they do
  not trigger indent breaks (W-36b) or block quotes (W-39). The drop cap is excluded from book
  statistics (W-28…W-30) and is never a heading candidate (W-42).
- **Output** *(changed after KOReader review)*: the rejoined letter is wrapped in
  `<span class="dropcap">` (after any opening quote), so it stays a little larger (W-106).
- A drop cap drawn as an image is kept as a small inline image unless the PDF gives its letter
  (ActualText or alt text), in which case the letter is used and the image dropped.

*Origin:* extends W-10 (small caps, the space exception, the effects on later stages). *Why:*
"T he morning" or a giant "T" paragraph is a glaring error on the first page of most novels. See Q-16.

**W-108 Ligatures and unmapped glyphs.** *(S2; extends W-07 and W-02.)*
- **Ligatures:** expand U+FB00–FB06 (ﬀ ﬁ ﬂ ﬃ ﬄ ﬅ ﬆ) to their letters everywhere, after W-11 has
  measured widths. Count expansions in the report.
- **Unmapped glyphs** (private-use code points, or no Unicode at all because the font lacks a
  ToUnicode map): derive a character only from evidence we can trust, when the extractor exposes
  it:
  - a standard glyph name (Adobe glyph list names, `uniXXXX`, `uXXXX[XX]`), including ligature
    names (`f_i`, `fi`, `f_f_l`) and suffixes (`a.sc` and `a.smcp` give the letter plus small caps,
    `one.osf` and `one.oldstyle` give the digit);
  - the symbol-font convention where U+F020–F0FF stand for U+0020–00FF.
- *(Changed after KOReader review.)* **Adobe expert private-use characters** are mapped always,
  without the per-font check: U+F721–F77E and U+F7A1–F7FF stand for U+0021–007E and
  U+00A1–00FF. This covers old-style figures (U+F730–F739 → 0–9) and small-cap letters
  (U+F761–F77A → a–z, U+F7E0–F7FE → à–þ). It is a fixed published convention, so there is
  nothing to guess (poincare's "1905" came out as four unknown characters).
- **Verification per font:** accept a font's derived mapping only when at least
  `GLYPH_MAP_MIN_WORDS` words in that font were checked and at least `GLYPH_MAP_LEXICON_MIN` of
  them are words in the book lexicon built from the other, properly mapped fonts. Otherwise leave
  the characters unmapped.
- Unmapped characters count toward the garble score (W-02, W-92). They are never guessed from
  glyph shapes in version 1.

*Origin:* new; extends W-07. *Why:* a missing ToUnicode map is common in
older PDFs, and a confident fix rescues a book, but a wrong mapping produces fluent-looking
nonsense, which is why it must be checked against the book's own words.

**W-2164 Text with a rule through its middle is struck out.** *(New in WP-IB; S3 `markStruck`; the
style in S11 and S18; written as `<s>`.)* A thin level rule (no thicker than 0.12 em) that runs 0.15
to 0.42 em above a line's baseline strikes the text under it, when it starts and ends within 0.35 em
of the ends of words and is about as long as they are. A stroke counts with its width, for a wide one
is a highlight, and must not slope. Pieces of one rule that touch at one height are read together: word processors
and TeX draw a piece to a word, a letter or a space. The run is cut at the ends of the struck words.
Two letters or figures at least must be struck, as many as other signs, and none in a maths font.
*Why:* deleted words of a revised text, an invalid question of a survey and a linguist's silent copy
read like the rest. *Not a strike:* an underline runs below the baseline (a raised number's own underline does not strike
it), a fraction's bar has its terms over and under it (so a raised or lowered letter must be touched too), the lines of tables, forms and charts run on
past the words, several rules through one word are the bands of a shaded ground, and a rule
under a ground painted later does not show. *Left:* a single struck letter.

**W-109 Small caps.** *(S2–S3 detection, S11 output; extends W-59 and W-60.)*
- **Signals:** (a) the font name has a small-caps token (W-59) or the glyph names have a `.sc` or
  `.smcp` suffix (W-108); or (b) synthetic small caps: a run of uppercase letters on the same
  baseline as full-size text, whose size is `SMALLCAPS_MIN_RATIO`…`SMALLCAPS_MAX_RATIO` × the
  size of the full capitals or body text next to it, in the same font family.
- **Output:** keep the text's case exactly as the source gives it, and wrap the run in
  `<span class="small-caps">`. Full-size capitals in the same word stay outside the span
  ("T<span class="small-caps">HE</span>").
- **Size:** a small-caps run counts at the size of the neighbouring capitals or B, not its own,
  for line grouping (W-11), superscript tests (W-12), paragraph size changes (W-36c), and book
  statistics.
- **Lead-ins:** small caps on only the first line of a paragraph (a chapter's opening words) are
  a lead-in: styled, but not a heading cue (W-42b).

*Origin:* new; extends W-59's name test. *Why:* small caps are everywhere in fiction openings and
headings. Lowercasing or uppercasing them changes the text, and ignoring their size breaks
paragraphs.

*(Changed in language round.)* Synthetic small caps (b) need a neighbour that is mostly cased
letters: a Latin capital beside Han, Devanagari or Arabic text is not small caps. A font-name
small-caps signal (a) is ignored for text with letters but no cased letters.

*(Changed in WP-BO.)* Synthetic small caps (b) sit on their neighbour's baseline: a capital run
further than `SUPSUB_MIN_SHIFT_EM` × the neighbour's size off it is a subscript or superscript
(W-12's own shift), never small caps. *Why:* pdf.js names fonts by ids ("g_d0_f4"), so the
same-family test passes for any two fonts, and every capital index of a maths paper ("B_Q",
"W^K", "R^{n×d}") came out as small caps in its script. About 12,000 such runs in 100
maths-heavy dev, wide and scoreboard files.

#### Checks, report and later edits

**W-110 Link check.** *(Runs in S17, after S18 has written the files.)*
- Every `id` is unique across the book.
- Every internal href must resolve to an existing file and, when it has a fragment, to an
  existing `id` in that file. This covers nav, NCX, page list, landmarks, guide, the linked
  contents page, noterefs and back links, and PDF links.
- **Repair once:** an unresolved body link (W-103) is unwrapped and its text kept; an unresolved
  nav, NCX or contents entry is retargeted to the nearest preceding `id` in the same file, or
  dropped if the file is missing; each repair is a warning.
- After repair, any dead link left is a bug: give up with reason `dead-link` (W-94). Never ship a
  dead link.

*Origin:* new. *Why:* a dead contents link is worse than a missing one, and readers handle them
inconsistently.

**W-111 Conversion report.** *(Built throughout; returned by `convertPdf`.)* `convertPdf` returns
`{ epub, report }`. When it gives up, it returns `{ gaveUp, report }` with no EPUB, where
`gaveUp` is `{ code, message, page? }` (for example `scanned`, `garbled`, `maths`, `layout`,
`quality-retention`, `quality-joins`, `dead-link`, `timeout`, `error`). The report has:
- **outcome:** `ok` or the give-up reason, with the rule that decided it;
- **versions:** converter name and version, extractor name and version;
- **timings:** total and per-stage milliseconds, and peak memory when available;
- **pages:** total, text, image-only, blank, scanned; skipped pages, each with page index, label
  and reason (`cover`, `blank`, `contents-dropped`, `furniture-only`, `image-furniture`);
- **sources:** tagged or untagged mode, outline used / unusable / none, where heading levels came
  from (W-54);
- **metadata:** every field's value and source (`caller`, `pdf`, `detected`, `default`), the ISBN
  candidates (W-99) and the language with its scores (W-100);
- **counts:** chapters, chapter files, headings by level, paragraphs, footnotes linked and
  unlinked, images, tables kept as images and as text rows, scene breaks, lists, hyphen joins and
  kept hyphens, running heads, page numbers and watermarks removed, drop caps, ligatures expanded,
  glyphs mapped and unmapped, links internal / external / dropped, nav entries, page-list
  entries, and the contents page outcome (`linked`, `dropped`, `none`);
- **quality:** the W-83 retention, W-84 join and paragraph figures, the garble fraction, and the
  low-structure flag (W-85);
- **warnings:** a list of `{ code, page?, message }`, in page order, capped at
  `REPORT_MAX_WARNINGS` with a count of the rest.

The report is plain JSON, never stored inside the EPUB, and contains no text from the book
beyond titles and short labels. *Origin:* new; it carries W-95's record. *Why:* the host app
needs it to explain a result to the reader ("12 footnotes linked", "kept as PDF: scanned"), and
the trial compares decisions through it.

**W-150 Drop ledger.** *(New in WP-K; built in S2, S5, S16 and the extractor, reported in S19
as `report.dropped`.)* Every rule that takes text out of the book records what it took: the
rule's W-id, a kind, the page and the text (and its size). The rules that record are:
- W-06 duplicate and overprinted runs (`overprint`);
- W-133 text clipped out of sight (`clipped`, in the extractor);
- S5's furniture: page numbers and running heads W-17…W-19 (`page-number`, `running-head`),
  W-05 and W-125 Artifact lines (`artifact`), W-22 watermarks (`watermark`); lines that are
  part of a float (W-114) are not drops, their text goes into the float's picture;
- W-77 and W-102 contents pages (`contents`, the whole page as one drop);
- W-82 page 1 (`cover-picture` when its picture is the cover, `cover` otherwise).

The report carries, per rule, the kind, the drops and their words; the totals; the body size;
and a sample of `LEDGER_SAMPLE_MAX` (40) drops in page order, each text cut to 120 characters
(so the report now carries short runs of the book's text: running heads, stamps, the first
words of a dropped page). It also counts the pictures S16 left out by reason (`mask`,
`furniture`, `background`, `tiny`, `not shown`, `one colour`, `text`, `unreadable`, and
`inline` for pictures inside a text line) and lists the lost ones (`unreadable`). The EPUB is
not changed by any of this. `inspect("ledger", drops)` gives the whole list.

The checker (`checkLost` in test/checks/checks.ts) uses it: every word of the PDF's text must
be in the EPUB, inside a float's or a kept picture's box, or in the ledger. What is left is
*unexplained missing*, the `content-lost` check, and the dev-set judge calls a file bad when it
is over 0.5 % of the PDF's words (and at least 10 words). The words are counted as the other
text checks count them, with three more allowances: letter-spaced text ("C H A P T E R") is
joined back (and split at the words the EPUB has), a missing word found inside a word only the
EPUB has, or made of words only the EPUB has, is found (run-together text, a lost space in
right-to-left text), and a broken text layer (`unreadableLayer`) is skipped. The ledger
explains line drops before whole-page drops, in page order.

*(Changed in WP-K2.)* Three allowances changed or were added:
- a compound is found as its two halves in the EPUB only where the PDF breaks it at a line-end
  hyphen, at that place ("tea-" over "time"); a lost "nowhere" is no longer "no" and "where"
  found elsewhere;
- in a maths-dense PDF line (a maths sign or Greek or maths letter, and at least
  `MATH_SHORT_SHARE` (30 %) of its pieces one or two characters), a run of pieces whose
  letters, spaces left out, are a run of the EPUB's letters (spaces left out too) of
  `MATH_STREAM_MIN` (8) letters or more is found: multi-letter variables ("lnb", "a b c") are
  split differently on the two sides;
- a drop whose letters are all in one of its page's PDF lines, in another order, and are at
  least `DROP_LETTERS_SHARE` (80 %) of that line's letters explains that line's words: a side
  tab of letters drawn one under another, which the converter reads in another order than the
  checker (and with a few letters overprinted away).

*(Changed in WP-BW.)* Four checker fixes, after most of the open sets' remaining "lost"
words turned out to be the checker's own misreadings:
- a page whose box does not start at the origin (a page cut from a spread) is measured from its
  box's corner, so the text inside its pictures is found inside the floats' boxes;
- a PDF line of at least `LINE_STREAM_MIN` (6) letters whose letters, spaces left out, are a
  run of its page's dropped letters is explained by that drop: a running head the two readers
  cut into words differently ("Le Re GARD É T RAN GER" against "LE REGARD ÉTRANGER"), or a
  footer the converter dropped in two pieces;
- a missing word of `GLUED_MIN` (10) letters or more, printed with no spaces in the PDF's text
  layer ("TheResultsandEffects"), is found in the EPUB's letters with spaces left out;
- a letter-spaced run takes in two-letter pieces between single letters (a kerned pair: "C o
  m pa r i s o n s"), while at least `SPACED_SINGLE_SHARE` (60 %) of its pieces are single
  letters.

An audit of the ledger, kept apart as `drop-suspicious`, flags drops that look wrong even
though they are listed: one drop over `DROP_SUSPICIOUS_WORDS` (25) words (unless its text
prints on `DROP_REPEAT_PAGES` (3) pages or more); a whole page's text (at least
`DROP_PAGE_MIN_WORDS` words and `DROP_PAGE_SHARE` of the page); and, for text printed on one
page only and not at the page's top or bottom edge (the outer `LEDGER_EDGE_SHARE`, a tenth,
where running heads and stamps sit; a head that names its chapter prints once), body-size text
on page 1 or 2 (`DROP_FRONT_MIN_WORDS`) and furniture printed once (`DROP_UNIQUE_MIN_WORDS`). Numbers do not count; contents pages and the cover picture's page
are not audited (the contents come back as the book's contents, the picture shows its text).
A suspicious drop makes the file bad for the judge too (`content-lost: <why>`).

*Origin:* new. *Why:* the text checks could not tell a deliberate drop from a lost line, so
every running head counted as missing, and a real loss hid among them. With the ledger, what
the converter chose to leave out is on record, and anything else missing is a bug.

**W-112 Editable package layout.** *(S18.)* Write the EPUB so metadata can be changed in place:
- All book metadata lives only in the OPF (`OEBPS/content.opf`, found through
  `META-INF/container.xml`), plus the NCX `docTitle` and `docAuthor`. Chapter and nav `<title>`
  elements hold the chapter title or "Contents", never the book title or author.
- The cover is two files: the image (manifest item `cover-image`, `properties="cover-image"`, also
  named by EPUB 2 `meta name="cover" content="cover-image"`) and `cover.xhtml`, a page with only
  the image, sized by CSS percentages, no fixed dimensions. A dedicated cover opens the spine
  with `linear="yes"`. A secondary facsimile under W-82 follows chapters with `linear="no"`.
  Both have a cover landmark and guide entry.
- Every metadata element we may rewrite has a fixed `id` (`title`, `creator-N`, `series`,
  `pub-id`, `isbn`, `lang`).
- The ZIP stores `mimetype` first and uncompressed, then the other entries in a fixed order.

*Origin:* new. *Why:* the host app lets readers fix a title, author, series or cover after
upload, and doing that by reconverting is slow and can change the text.

**W-113 `updateEpubMetadata(epub, metadata)`.** A separate function that changes metadata without
any layout work.
- **Input:** EPUB bytes (from this converter; other EPUBs are best effort) and a metadata object
  in the W-97 shape. A field that is present replaces the old value; `null` removes it; an
  absent field keeps the old value.
- **What it rewrites:** the OPF metadata elements (W-98), the NCX `docTitle` and `docAuthor`, and
  for a new cover the cover image (replacing or adding the `cover-image` item) and `cover.xhtml`.
  Replacing a secondary facsimile with an explicit cover restores the first linear spine item.
  A language change also rewrites `xml:lang` and `lang` on the root `<html>` of each XHTML file,
  and nothing else in those files.
- **What it keeps:** `pub-id` (the unique identifier), all other OPF elements it does not own,
  including unknown `meta` elements, and every other ZIP entry byte for byte, without
  recompressing. `dcterms:modified` is the caller's `modified`, else the previous value.
- **Output:** new EPUB bytes; the input is not changed. The result must pass EPUBCheck when the
  input did. On any error (no OPF, unreadable ZIP, bad image) it throws with a reason and returns
  nothing partial.
- It is deterministic (W-96): the same input and metadata give the same bytes.

*Origin:* new. *Why:* metadata edits must be fast, safe and must never touch the book's text or
the reader's position.

---

**W-135 Every table fits a 6-inch screen, or is written as row blocks.** *(New in WP-T; S18,
writer; shared with html-to-epub through `epub-narrow/fit`.)* After a chapter is rendered, each
table (innermost first; layout tables of one column are left alone) is measured in characters:
a column's least width is its longest word or its text up to `COLUMN_SOFT_CHARS`, its natural
width its widest cell on one line, each plus `COLUMN_GAP_CHARS` (the same measure the narrow
EPUB uses). The line is `SIX_INCH` (52 characters), and a table at `TABLE_FONT_SCALE` has
52 / 0.9 of them. Then:
1. Natural widths fit: the table stays as it is, marked `fit`.
2. Least widths fit: the table is set `width: 100%; table-layout: fixed` with a `colgroup` of
   percentage widths (each column its least width plus a share of the spare room in proportion
   to how much more it wants), so cells wrap instead of overflowing (`fit-wrap`).
3. Every body cell outside the first column is short (at most `SHORT_CELL_CHARS`) and the least
   widths fit at `SMALL_TABLE_FONT_SCALE`: the table is set that much smaller (`fit-small`).
   Numbers lose their meaning when split; prose does not need it.
4. Otherwise the table becomes row blocks (`div.narrow-table`): each row a block led by its
   first cell, each other cell on its own line after its column header in bold ("Header:
   value"). Header labels after the first row carry `narrow-repeat` so word counts can skip
   copies. A table with fewer than two body rows has nothing to label and is wrapped as in 2.

Cells' paragraphs lose their indent and justification inside a fitted table (they ate a narrow
column's room). *Why:* a table wider than the screen is cut off or squeezed to a letter a line
on a 6-inch reader; a stacked row reads as a short list. The fixed five-column cut html-to-epub
used is gone: a five-column table of sentences now stacks, and a seven-column table of numbers
stays a table. *Accessibility:* a kept table keeps its `th` headers; row blocks keep each value
next to its header in text, so a screen reader speaks "Header: value" without table navigation.

*(Changed in WP-EX, W-135.)* At enlarged text sizes the reader may have less
space than the table fit allowed. Permit emergency breaks in long words and URLs.
Keep any remaining horizontal scrolling local to a table figure. Keep every
character, link target and cell. A reader ignoring overflow still has the usual fit.

**W-2015 Values under one heading stay apart in a card.** *(New in WP-HE; `epub-narrow`
`tables.ts` `asRows`, so also for web articles and the narrow EPUB.)* Neighbouring columns under
the same header cell share one line of a card. Their values are divided by " · ", and an empty
cell before a later value keeps its place: "Households: 2 087 · 75 · 3.6", "Households: 2 087 · ·
3.6". Empty cells at the end add nothing, and a line without a heading does not open with a dot.
Cells with paragraphs of their own already stand apart. Columns that a short header row does not
reach are not a group: each value has its own line. *Why:* with a space between them "2 087 75
3.6" reads as one number.

**W-2016 A value under several headings names them all.** *(New in WP-HE; `asRows`
`labelCells`.)* A cell that spans columns with different headings was labelled with the first one
only. Now the headings of all the columns it covers are named, those of one header row divided by
" · ": "First week · Second week: withdrawn". A heading over all of them is named once. When such
a cell is the only text of its row and does not start in the first column, it is the title of the
rows below ("Share of exports" over three countries): it stands alone, without a heading.

**W-2017 Pictures side by side are read one after the other.** *(New in WP-HE; `asRows`
`pictureBands`.)* A table without headings, whose rows are a picture in every column and then rows
of text under them, is written column by column: the first picture with all its text, then the
second. A line of text that stops inside a sentence goes on with the next. Read row by row, the
notes of two charts alternated line by line and every first one was bold. Any other mix of
pictures and text, a spanned cell or a header row leaves the table to the usual cards.

**W-1230 A screenplay is found by its typed indents.** *(New in WP-BX; `s9-screenplay.ts`
`findScreenplay`, called after S5.)* A script typed to the screenplay convention sets every line
at one of four left indents (action, dialogue, parenthetical, character cue) in a fixed-pitch
face. The book is a screenplay when all of these hold on its pages that are at least
`SCRIPT_MONO_SHARE` fixed-pitch (by the font, by runs that advance 0.6 em a character, as a
typewriter face does, or by a font whose short runs all advance alike, `SCRIPT_EVEN_SHARE`):
- the action indent is the leftmost indent that 5% of rows start at, with scene numbers and
  timecodes taken off;
- at least `SCRIPT_MIN_CUES` cues are found, with `SCRIPT_CUE_SHARE` of them at one indent. A cue
  is a row in capitals, no longer than `SCRIPT_CUE_MAX_CHARS`, at least 8 characters right of
  action, with a row under it that is indented less but more than action;
- the dialogue indent (the median under cues) is at least `SCRIPT_INDENT_MIN_STEP` characters
  from action and from the cue indent;
- at least `SCRIPT_MIN_SCENES` scene headings (INT./EXT., or capitals after a scene number) or
  transitions are found;
- at least `SCRIPT_FIT_SHARE` of the rows start at one of the four indents (within
  `SCRIPT_INDENT_TOL` characters), are transitions, or end at the right margin.

The script's pages are those from the first page with a cue or a scene, each with
`SCRIPT_PAGE_FIT_SHARE` of its rows on the indents. The book's own measures are used throughout:
the character advance, the line pitch (the smallest baseline step at least a quarter as common
as the most common one) and the action lines' right edge (their 95th percentile, short of
margin marks). Script pages get no floats (W-114) and skip S8–S10. *Why:* typed scripts came out
as `<pre>` code (fixed-pitch text, deep indents), as tables, or as pictures of the page. On a
6-inch or narrow screen the code block scrolls sideways or shrinks the type. *How it could go
wrong:* a typed document with a cue-like pattern, such as capitals over indented lines at four
indents with scene headings. Code listings, typewritten novels and forms fail the cue and scene
tests (see the tests). A stage play set in a fixed-pitch face with centred cues and no scene
headings is not found and goes through the normal stages.

**W-1231 A script page is laid out by its elements.** *(New in WP-BX; `screenplayBlocks`.)*
Each row of a script page takes a role:
- a transition (capitals of five words at most, ending in "TO:" or opening with FADE, CUT,
  DISSOLVE and the like) is a `script-trans` paragraph, set right in small type;
- a scene heading at the action indent becomes an h2 heading (`script-slug`), listed in the
  contents under the title. A heading set over two rows is one heading;
- a cue (capitals at the cue side with a dialogue row under it) is a bold `script-cue`
  paragraph;
- a row in parentheses on the dialogue side is an italic `script-paren` paragraph;
- other rows on the dialogue side are `script-dialogue`;
- rows at the action indent are `script-action`. A lone short row in capitals between blank
  lines is a `script-shot`.

Rows of one role with no blank line between them join into one reflowed paragraph. The
fixed-pitch style is dropped from the runs, so nothing is set as code. The look is a stylesheet
written only into books with script elements: cues, parentheticals and dialogue indented 1.2 em
(margins only, no flex or grid). *Why:* a reader wants the conventions (who speaks, what they
say, where the scene is) without the typewriter geometry, which does not fit a small screen.

**W-1232 A script's margin numbers go to the ledger.** *(New in WP-BX.)* Scene numbers ("12",
"12A", "A12", with revision stars) and timecodes ("10:00:40") are taken off as furniture
(kind `screenplay`) and listed in the drop ledger:
- at a row's left, set apart by two spaces, or by half a character when the text after them
  starts on the action indent;
- at a row's right, two spaces past the text and right of the action column's middle;
- when they are cut out of a piece that also holds the heading (left of the action indent with
  the heading on it, or running past the action lines' right edge), at the typewriter's advance.

Pieces right of the action lines' right edge (revision marks, music and sound notes in a margin
column) and lone numbers in the margins go too. *Why:* the numbers are production furniture.
Left in, they made every scene heading read "12 INT. HOUSE - DAY 12". *How it could go wrong:*
a margin note of real content (a music cue's title) is dropped; it is in the ledger.

**W-1233 "(MORE)", "CONTINUED" and the repeated cue go to the ledger.** *(New in WP-BX;
`joinSpeeches`.)* "(MORE)" under a speech, "CONTINUED:" or "(CONTINUED)" at a page's top or foot,
and a cue that opens a page and repeats the speaker the page before ended on ("NAME (CONT'D)",
or the bare name after "(MORE)") are dropped to the ledger. A cue's own "(CONT'D)" inside a page
(the speaker resumes after action) is kept.

**W-1234 Dual dialogue reads one speech after the other.** *(New in WP-BX.)* A row with two cues
side by side is followed down to the next blank line, and each row is split at the middle
between the two cues. The left speech is written first, then the right.

**W-1235 A speech broken by the page reads as one.** *(New in WP-BX.)* When W-1233 drops the
repeated cue and the page goes on with that speaker's dialogue, the dialogue joins the paragraph
it continues, with the page marker between them.

**W-1236 The title page gives the title.** *(New in WP-BX.)* Among the first
`SCRIPT_TITLE_MAX_PAGES` pages with text, a page before the script's first page with at most
`SCRIPT_TITLE_MAX_ROWS` rows, half of them fixed-pitch and none a scene heading, is a title page. Its first group of lines
is the title, a centred h1 (`script-title`), and its other groups are centred paragraphs. The
title page is not removed as a cover (W-82). The title is the book's title, ahead of the PDF's
title, which for scripts is mostly the draft's file name or "Print". The scene headings are
listed under it in the contents. S14 does not re-rank the script's headings.

*(Changed in WP-BY.)* Titles were often wrong: the draft line at the top of the page, the PDF's
file name, a running head's revision label, a scene heading read as the largest text.
- **Which pages.** The first page with text may be set in any face (a title page set in a
  display face before a typed script); later title pages are half fixed-pitch as before. A
  page counts as the script's first page only for a cue whose next line is set left of it (a
  speech), not for a centred title of two lines in capitals.
- **Which line.** Each row of the title page is read as: a credit ("Written by", "by",
  "Screenplay by", "Based on …", and the names under a credit ending in "by", down to the next
  blank line); an episode line ("Episode 1:", "EP.1", "PILOT EPISODE"); a small line (a date, a
  draft or revision word, a page colour before such a word, a file name, an address, a phone
  number, an e-mail, a company, a copyright line, a transition, and every line of a group that
  holds an address or a registration); or text. The title is the most
  prominent text row: the largest type, then bold, then capitals, then centred (its middle within
  `SCRIPT_TITLE_CENTRE_SHARE` of the width from the page's middle), then the topmost, with the
  rows under it in the same group set alike. The episode line, when there is one, follows it
  after a dash ("BODYGUARD – Episode 1").
- **Layout.** The title is the page's h1, first; every other row follows in page order as a
  centred paragraph, the small lines in small type (`script-title-small`). Nothing on the page
  is dropped.
- **Other sources.** With no title from a title page, a PDF title counts as it is only when it
  holds no draft word; otherwise the running head on half the script pages or more comes next
  (pieces set left of the page's middle; a head at the right is a revision label, "Pink Rev." or
  a draft's name; "CONTINUED" is no head), then the PDF title cut short. The cut is at the first
  draft or format word (draft, revised, amends, version, shooting, script, screenplay, final,
  pages, …), date, file extension (".fdx", ".pdf", …), page colour before a revision word, or
  "by" after a full stop or a dash: "Go - Final Shooting Script" → "Go", "Great Expectations -
  Shooting Script (10122011.fdx" → "Great Expectations". The largest text of the first pages
  (W-89) is never a screenplay's title (it is a scene heading or "FADE IN"); the file name
  comes after.
- **Cover.** A screenplay's page 1 is never drawn as the cover (W-82 step 2): it is typed text,
  and at the size of a small screen a picture of it cannot be read. A picture on page 1 (W-82
  step 1, artwork) is still the cover; else the book has none.
- *How it could go wrong:* a title that is itself a draft word ("Final Draft", "The Script")
  is cut to nothing from the PDF title, and on a title page it is read as a small line, so the
  next row is taken; a title page whose title is a picture gives the PDF title or the file
  name.

**W-1237 A scene left out reads as a line.** *(New in WP-BY; `roleOf`.)* "OMITTED", "OMIT",
"DELETED" and "SCENE 7 OMITTED" (with or without a scene number in the margin) are a small
paragraph of the text (`script-omit`), not a scene heading, so the contents list only scenes
that are there. They never count as scenes for W-1230.

**W-1238 Some scripts have no scene headings.** *(New in WP-BY; `findScreenplay`.)* A script
written as one continuous scene (no INT./EXT. headings, no transitions) is still a screenplay
when it shows at least `SCRIPT_CUES_PER_PAGE` cues for each of its fixed-pitch pages; all the
other tests of W-1230 hold as before. *How it could go wrong:* a typed transcript with a name
over each indented answer would be laid out as a script, which reads as it should.

**W-1239 A cue may be typed in mixed case.** *(New in WP-BY; `roleOf`.)* On a script page, a
row of a name (three words at most, each opening with a capital, no closing full stop or
comma) set on the cue indent, with the next line at the dialogue or parenthetical indent one
line pitch below, is a cue ("Jaggu", "SarFARAZ (V.O.)"). It is not used to find a screenplay
(W-1230 counts capitals cues only).

**W-1240 Double-spaced speeches and revision marks.** *(New in WP-CA; `dialoguePitchOf`,
`screenplayBlocks`, `cutRows`.)* Multi-camera scripts type their dialogue double-spaced. The
step from a speech's first line to its second is measured over the script (at most
`SCRIPT_DOUBLE_MAX` line pitches); when at least `SCRIPT_DOUBLE_MIN_SPEECHES` speeches are
measured, fewer than `SCRIPT_SINGLE_SHARE` of them are within a quarter pitch of the line
pitch, and their median step is more than one and a half line pitches, that step is the
speech's own line pitch (a single-spaced script measures an element gap after each one-line
speech followed by action at its indent, but its longer speeches step one pitch), and a speech breaks into paragraphs only where a line lies more than
`SCRIPT_GAP_PITCH` of those steps below the last. Before, each line of such a speech was its
own paragraph. A piece of asterisks alone ("*", "**") set right of the text's middle, at least
half a character from the text, is a revision mark and goes to the margin (drop ledger,
W-1232). *How it could go wrong:* a script that double-spaces only some speeches joins the
single-spaced ones as before and its double-spaced ones line by line.

**W-1241 Scripts set at one speech indent.** *(New in WP-CA; `findSpeechScript`,
`speechElements`.)* When W-1230 finds no indent model (the face is proportional, or the
script has fewer indents), a script is still found by its speeches. A cue is a row of
capitals naming at most `SCRIPT_CUE_MAX_WORDS` words (parentheses aside; not a scene heading,
transition, "MORE", "CONTINUED", number or "OMITTED"), set off by a blank line above, either
alone on its row with spoken text (lower case, or a parenthetical) on the next line at its x
("stacked"), or ending in a colon with spoken text a character or more to its right on the
same row ("inline", "DOROTHY: What's on?"; a line S3 kept in one piece is cut at that gap).
The script is found when it has `SCRIPT_MIN_CUES` cues, `SCRIPT_CUE_SHARE` of them at one x
(the speech indent); at least two speakers named `SCRIPT_NAME_REPEAT` times, together naming
`SCRIPT_NAME_REPEAT_SHARE` of the cues; the speaker changing from one cue to the next at
least `SCRIPT_TURN_SHARE` of the time; cues on `SCRIPT_SPEECH_PAGE_SHARE` of the text pages,
`SCRIPT_CUES_PER_PAGE` for each; `SCRIPT_MIN_SCENES` scene headings (W-1242) or transitions;
and `SCRIPT_FIT_SHARE` of the rows starting at the speech indent or the action indent (the
commonest other start). A page is laid out when `SCRIPT_PAGE_FIT_SHARE` of its rows fit and
at most `SCRIPT_SPLIT_ROW_SHARE` of them are split into columns. On the page, a cue is its own
paragraph (`script-cue`) and the lines after it at the speech indent are its speech (joined by
W-1240's step; a line wholly in parentheses right after the cue is a parenthetical) until a
blank line; other lines are action, joined while they stay at one x with no blank between;
leading scene numbers go to the margin. The rows S5 took for a running head are given back
when they sit at the speech or action indent and their text is on fewer than half of the
script's pages (a scene heading or a cue at a page's top). *How it could go wrong:* a play
or interview transcript with scene headings is laid out as a script, which reads as it
should; one without them, and a manual's "NOTE:" and "WARNING:" lines, have no scenes and
are left alone.

**W-1242 A bold line naming INT or EXT is a scene heading.** *(New in WP-CA; `speechSlug`.)*
In a W-1241 script, a scene heading is a line opening with INT./EXT. (W-1231), or a line all
in bold that names INT or EXT as a word ("1- CHALET, SALON – INT/JOUR", "SCENE 4. PUB. INT.
STUDIO"); a bold heading running onto a second bold line is one heading.

**W-1243 A side column of notes and timecodes.** *(New in WP-CA; `findSpeechScript`,
`speechElements`.)* Post-production scripts set timecodes, music cues and captions in a
column left of the script. When at least `SCRIPT_SIDE_SHARE` of the pieces starting three
characters or more left of the speech indent end before it, the pieces starting left of that
line are a side column: timecodes and numbers go to the margin (drop ledger, W-1232), other
side lines (joined while they lie within one and a half line pitches of each other) become a
small italic note (`script-note`) before the script element they stand beside. A side line
that S3 ran into the script column is cut where a run starts in the column. *How it could go
wrong:* a script whose action starts well left of its speeches and stays short would read its
action as notes; the share test keeps a script whose action runs past the speech indent out.

**W-1244 A box's margin is no gutter.** *(New in WP-CC; S6 `besideGap` in `withSideBoxes`, on
W-170 and W-381.)* W-170 orders a page without its side boxes and pull quotes, then checks that
every gutter of the whole page (ordered with the boxes) is still found without them, else it
orders the page whole. A gutter of the whole page is now also kept when it is only the blank
between a box and the page text beside it on the box's rows: between the box's edge and the
nearest edge of the text on that side, with `COLUMN_MIN_GUTTER_EM` of slack, and at least
`COLUMN_MIN_ROWS` lines on that side; and that side's column runs past the gutter off the box's
rows (the median far edge of at least `COLUMN_MIN_ROWS` lines there that start, or end, where
most lines beside the box do). *Origin:* new. *Why:* a pull quote set over the gutter of a
two-column magazine page, or a box set into one column, leaves the lines beside it short; the
whole page then found (or took from the book's W-117 grid, which the magazine's three-column
pages set) a gutter in the blank beside the box. The page without the box read as the two
columns it is, but that gutter was missing there, so W-170 fell back to the whole page, which
cut the rows above and below the box into one band per row and wove the two columns line by
line; W-84 then kept the page as a picture (W-450), or the whole issue gave up. A column that stays clear of the gutter above and below the box is a column of its own (a
tinted column of three that starts under a figure is taken for a box), and its gutters stand.
*How it could go wrong:* a column set short only on the box's rows and nowhere else on the page
(a box that runs the column's whole height) gives no lines off the box's rows, so its gutter
still vetoes the page without the box, as before.

**W-1245 A table ruled down but not across is a ruled grid.** *(New in WP-CF; S16
`columnRuledGrid` in s16-diagrams.ts; changes W-601's `textGrid`.)* W-601 takes a cluster as a
ruled grid of cells only when `GRID_MIN_ROWS` bands between row rules hold text on both sides of
a divider. A table whose columns are ruled all the way down but whose rows are parted by space,
or by a rule every few rows, has one or two such bands, so it was no grid. It is now a
**column-ruled grid** when at least `COLUMN_RULED_MIN_DIVIDERS` inner dividers (upright thin
pieces at one x, within 1 pt; a rule drawn a row at a time counts whole) each run down
`COLUMN_RULE_COVER` of the cluster's height or more, two level rules or more run across
`COLUMN_RULE_COVER` of its width (its frame, the rule under its head), no run of text crosses a
divider where it is drawn, and at least `GRID_MIN_ROWS` rows of text (lines on one baseline)
have words on both sides of an inner divider. As with W-601, it counts only when W-130's
`tableGrid` can part its lines into cells (it finds the rows from the space between them), and
is then a table written as text. *Origin:* new. *Why:* an interview transcript set as a table
(a case code, the speaker, the speech in sentences over several lines), a thesis's plan of
parallel columns of steps, a page-tall comparison of two columns of prose: the cluster's
prose share made it an aside, so its lines stayed page text, S6 read the cells row by row
across the columns (a speaker's name between two lines of the speech before it, or the lines
of four cells woven into one), and W-84 kept the page as a picture (W-450). *How it could go
wrong:* a framed page or box of three columns of running text with column rules between them
is taken as a three-column table with a row per paragraph gap; one column rule (a framed page
of two columns, a box with a side gloss) is never enough.

**W-1246 The classic symbol fonts' codes read in their own encodings.** *(New in WP-CH; S2
`mapSymbolEncodings` in s2-glyphs.ts, after W-1081 and before W-108's `repairSymbolFonts`.)* A
run in Symbol, Wingdings, Wingdings 3 or Zapf Dingbats (the font's name less its subset prefix,
spaces and underscores: "SymbolMT", "Symbol,Bold", "StandardSymbolsPS", "Wingdings-Regular",
"Wingdings3", "ZapfDingbatsITC", "Dingbats") has each private-use character U+F020–F0FF read as
the character its code (less U+F000) stands for in that font's published chart: Symbol's Greek
letters, maths signs, arrows and big-sign pieces (A0–FE); Wingdings' signs, circled numbers,
bullets, stars and arrows; Wingdings 3's plain arrows and pointers (21–24, 74–75); Zapf
Dingbats' whole chart (U+2701 onward, with the signs Unicode moved elsewhere). A code with no
character in a chart, or one whose Unicode character is a picture no reader's fonts draw, stays
as it was. Other fonts are untouched; a font that only names a symbol font in its family (a
"Symbol" text face) is not one of these names. *Origin:* new. *Why:* Word embeds these fonts as
subsets whose ToUnicode sends each glyph to U+F000 plus its code, so π, λ, ∑, ↑, ↓, ►, ➡, ⬄,
✓ came out as boxes ("where  t is headline inflation"), in formulas, arrows between steps and
tick tables of reports and theses. *How it could go wrong:* a font named like one of these
whose glyphs follow another encoding would get the chart's characters; W-108's lexicon check
still runs after, on what is left.

**W-1247 A tall sign's pieces read as the sign.** *(New in WP-CH; `ADOBE_PIECES` in
s2-characters.ts `cleanText`, `signPiecesOnly` at S9, S18 `joinSignPieces`; works with W-11 and
W-705.)* The Adobe glyph list's codes for the pieces of a tall bracket, brace, integral and bar
(U+F8E5–F8FE, which pdf.js gives for TeX's extension fonts) are written as Unicode's pieces
(U+239B–23AE, ⏐ U+23D0, ⎯ U+23AF); the list's ®©™ codes (F8E8–F8EA) as ®©™. A paragraph of
nothing but pieces (the parts of a brace set beside other lines) goes to the drop ledger
(`sign-piece`). Last, in every text of the book, a run of pieces (spaces allowed between them)
becomes the one piece that stands for the whole sign: an opener's top piece ⎛ ⎡ ⎧ gives ( [ {,
a closer's bottom piece ⎠ ⎦ ⎭ gives ) ] }, an integral's top ⌠ gives ∫, and the other pieces go
(middles, extensions and the other end), leaving one space where they stood between words.
*Origin:* new. *Why:* braces of case analyses and logic programs, brackets round feature
matrices and big parentheses came out as boxes; once read as pieces, a stack of them still read
"⎧⎪⎪⎨ … ⎪⎪⎪⎬" between the words, and a line of pieces alone became a section break ("* * *",
W-705) in the middle of a formula. *How it could go wrong:* a sign whose top piece fell on
another line than its text puts the opener before the line above; a closer whose bottom piece
was lost is dropped; an opener drawn without its top (a bracket of only extensions) is lost.

**W-1248 An estimate's standard error stays in its row.** *(New in WP-CK; S16 `gridOf`.)* A row
starts at a label that begins with a capital, a digit or a signed figure ("-0.536*"). Where two
row labels have only figures between them and all those figures are in brackets
("(0.313)", "[2.1]", with stars), the row cut goes halfway between the lowest bracketed figure and
the next label, not in the widest white stripe between them. *Origin:* new. *Why:* regression
tables print each estimate over its standard error with even spacing, so the widest stripe was
often between an estimate and its own error, and each error became the start of the next row.
*How it could go wrong:* a table whose bracketed figures belong to the row below (a note under
the next row's label) would give them to the row above.

**W-1249 Columns under a spanning head, and figures set as one piece.** *(New in WP-CK; S16
`splitFigures`, `gridOf`.)* With no column rules: (1) a text piece of two or more figures
separated by spaces ("-0.214*** -0.903*** 0.123***") is split into a piece per figure, each as
wide as its characters at the median width of the lone figures on the page, the spare width
shared evenly between them; (2) a line that is one phrase on its own (a head over several
columns, "Local projection horizon, h") does not veto the column gaps of the rows under it, as
long as it starts right of the stub; (3) such a row of one short phrase (under `HEAD_MAX_WORDS`
words) is a head cell spanning the columns it stands over instead of a reason to give up.
*Origin:* new. *Why:* LaTeX tables exported through some tools draw a row's figures as one
piece, and a centred head crossed every column gap, so a seven-column regression table came out
as two columns of run-together numbers. *How it could go wrong:* figures of uneven width get
pieces placed slightly off; a phrase row in a body that is a sentence still gives up (it has a
column rule or too many words).

**W-1250 A row label of two lines around its figures.** *(New in WP-CK; S16 `gridOf`.)* A stub
line with no figures on its level, whose stub line above is within two sizes, also has no figures
on its level, and has figures on a level between the two, is the lower half of one label (a
fraction's numerator over its denominator, a label wrapped round its figures). It does not start
a row, and joins the row of the label above. *Origin:* new. *Why:* a label set as a small
fraction put its numerator and its denominator in two rows, each with half the figures or none.
*How it could go wrong:* two one-line labels set very close round a lone row of figures would be
joined.

**W-1251 A head over pairs of columns over their own heads.** *(New in WP-CK; S16 `gridOf`.)* A
first row with two levels, whose lower level has cells in two columns or more that cross no
column gap, and whose upper level has a cell that crosses one, with no rule between the two, is
two header rows: the upper cells span the columns they stand over ("Wealth" over "(1) (2)").
*Origin:* new. *Why:* the group heads and the column numbers had been joined in each cell
("Wealth (1)", "(2)"). *How it could go wrong:* a head written on two lines whose second line is
split by the column gaps would become two rows.

**W-1252 Heads over an empty first column.** *(New in WP-CK; S16 `tableGrid`, with W-1048.)*
With no header found (or only a banner) in a table of three columns or more, up to three leading
rows whose first cell is empty but which have text are the header, when at least 60% of the rows
under them have a label in the first column and none of those leading rows is a sentence.
*Origin:* new. *Why:* rule-less statistics tables put the column heads over an empty stub, and
the narrow layout then had no header to repeat. *How it could go wrong:* a table whose first
data rows have no label (continued figures) gets them as heads.

**W-1253 A drop shadow's copy of the words.** *(New in WP-CK; S2 `removeOverprints`, with
W-06.)* A run of two characters or more with an identical run of the same size (within
`OVERPRINT_TOL`) up to `SHADOW_TOL` × size away in x and baseline is a shadow: the later run goes
to the drop ledger as an overprint, and the kept run is not marked fake bold. *Origin:* new.
*Why:* magazine heads and credits drawn with a shadow a fifth of an em off came out twice in the
text ("Typesetting and graphics Typesetting and graphics"). *How it could go wrong:* the same
short word set twice within a third of an em (a kerned demonstration of type) loses one copy;
a single character (leader dots, a spaced figure) never matches.

**W-1254 Part of a run drawn again over it.** *(New in WP-CK; S2 `withoutPartCopies`, after
W-06.)* On one baseline (within `OVERPRINT_TOL`), a run that is the start of a longer run of the
same size from the same left edge, or its end up to the same right edge, and lies within it,
goes to the drop ledger. A run that starts inside the run before it with that run's last words
(at least three characters, three of them letters, set within `OVERLAP_SHIFT_EM` of where those
words stand in it) loses those words from its start. *Origin:* new. *Why:* a page set again
after an edit kept the old pieces of a line under the new one ("Basic details of these re" under
"Basic details of these research-based studies", "erage" over "coverage", "lication and
development stages [20]" over "application and development stages"), so the EPUB printed them
twice. *How it could go wrong:* a run that really does repeat the words just before it at that
place (a stutter set on top of itself) is cut; an edited copy whose words differ ("education,
and" over "education and") is not caught.

**W-1255 A cell's words parted by a drawn space keep it.** *(New in WP-CO; S16 `splitFigures`,
`splitWords`, read by `cellLines`.)* When a table's text piece is split at its spaces (W-1249's
figures, or a head's words across a column gap), every word after the first is marked as
following a word space. Words that land in one cell are then joined with that space, as the
paragraph path joins them, whatever width the split guessed for them. *Origin:* new. *Why:*
W-1249 places each figure by a guessed width, so in a tightly set piece ("4, 5" drawn 20 pt
wide at 12 pt) the gap left between "4," and "5" was under `cellLines`' word-space test and
every "a, b" cell of a table came out as "a,b"; body text on the same page, never split, kept its
spaces. *How it could go wrong:* nothing is joined that was not split at a space, so figures
such as "1,000" or "3.5" never gain one; the split's guessed positions still decide columns.

**W-1256 Drawings and pictures asked for twice are made once.** *(New in WP-CM; `SourceCache` in
`src/extract/cache.ts`, `convertPdf`, the `cacheBytes` option.)* Drawings of page regions (S16's
renders) and the pictures' pixels the extractor hands over are kept, as copies, for the whole
conversion, in one store under `cacheBytes` less the PNGs' share (`CACHE_PNGS_SHARE`, W-1257).
`cacheBytes` defaults to `CACHE_BYTES` (64 MiB), small enough for a phone; a caller with memory
to spare may pass more (the command line passes 256 MiB), and 0 keeps nothing. Each answer is timed
as it is made; when the store is full, answers that saved less time for their bytes make room
for one that saves more, and one that would not is not kept. A drawing is known by its page,
region, scale, format and whether it is raw; a picture by its page and its place in the page's
drawing order (the extractor's ids are its own per session). A second ask, in the same pass or
in W-450's second pass, gets a fresh copy, so a caller that writes into the pixels (a mask, a
trim) never changes what the next one gets. *Origin:* new. *Why:* W-450's second pass opened the
PDF again and drew and decoded everything a second time: a 100-page magazine with one page read
out of order took 82 s and then 87 s, half of it drawing and decoding what the first pass had
already made; and a page whose figures share one box asked for the same region at the same
scale several times, at 10–20 s a drawing of dense vector art under 1 MB, so keeping what
cost most per byte saves most of the time in a small store. At the default, the slowest books
of the open sets took 15–25% less CPU time (a dense vector book 227 to 170 s, a magazine 217 to
185 s) for -12 to +110 MB of peak memory on 0.4–2.4 GB; 512 MiB saved only a little more CPU
time for 250–500 MB more. The answers are the extractor's
own, so the EPUB is the same, byte for byte, whatever is kept. *How it could go wrong:* memory
grows by up to `cacheBytes` (and the copies handed out); which answers are kept depends on the
time they took, so how long a conversion takes can vary a little more from run to run (never
its output); an extractor whose drawings change between asks (none does) would be answered with
the first.
*(Changed in WP-DB, W-1292.)* Only raw drawings, which callers write into, are copied; pictures
and encoded drawings are kept and handed out as they are.

**W-1257 Exact work done once.** *(New in WP-CM; `encodePng` and `keepPngs` in
`src/epub/png.ts`, `greyGrid`, `modeOf`, `encodePicture`, `orientRgba` in S16.)* Speed-ups that
give the same numbers: equal pixels are compressed to PNG once (the first PNGs made are kept
with their pixels, matched byte for byte, not by a hash alone); a picture is scaled down once
for its PNG and its JPEG (W-581); W-132's colour histogram is one array for every count, which
lists the bins it touched, so emptying it and finding its most common colour (the lowest bin of
the highest count, as a scan of every bin finds it) visit those bins and not all 262,144; an
opaque pixel's colour is read as it is rather than blended over white. The PNG memory is one
pool for the process, since the encoder is called from deep in the stages and the extractor:
each running conversion asks for its share of `cacheBytes` (`CACHE_PNGS_SHARE`, 16 MiB by
default), the pool holds at most the largest share asked for, however many conversions run at
once, and it is emptied when the last one ends; with no conversion running it keeps nothing.
*Origin:* new. *Why:* in the slowest books of the open sets, PNG compression, the histogram
scans and the second scale-down were the largest costs outside pdf.js, and W-450's second pass
compressed every picture again. *How it could go wrong:* nothing in the output; conversions
running at once share the pool's bytes (each still gets its own PNG).
*(Changed in WP-CY.)* The CRC-32 of PNG chunks and ZIP entries walks the bytes by index: the
loop over an iterator took several times as long, and every picture's bytes pass through it
twice; in a browser it was about 14 s of a picture book's conversion. Same numbers.

**W-1258 A list hangs from its markers.** *(New in WP-CQ; writer `renderList`, the stylesheet's
`.hang` rules.)* A list keeps its printed markers as text (`.lbl`, the reader's own bullets
off), and now every item hangs from its marker: the item is padded by the list's indent and its
first line pulled back by as much, and the marker, with the space after it, is an inline box that
wide, so the text after it starts where a wrapped line does. The indent is the list's widest
marker, measured from its characters on the generous side (narrow letters and stops 0.3 em,
brackets 0.35, small letters, digits and small bullets about 0.55, capitals 0.75, "m", "w", em
dashes and other signs up to 1 em) plus a 0.45 em gap, rounded up to half an em, from 1 em
("•") to 4.5 em. A nested list sits inside its item's padding, so its markers stand under the
text of the item above; the outer list is 1 em in from the text. A right-to-left book pads on
the right. *Origin:* new. *Why:* the marker was written as text before the item's words with no
indent, so a wrapped item's second line started under the marker, not under the text; a list
read as a paragraph with a symbol in front. *How it could go wrong:* a reader font far wider
than the estimate lets a marker run past its box into the first word (the box is a fixed
width); a reader without inline boxes still hangs the marker, but the first line's text then
starts a space after it rather than at the indent; markers of very different widths in one
list ("1." and "100.") share the widest one's indent.

**W-1259 Heavy discs and large squares as body-size bullets.** *(New in WP-CQ; writer
`bodyBullet`.)* A list marker that is a heavy geometric disc or a large square ("●", "⬤", "⚫",
"⏺", "○", "◯", "■", "□" and the like) is written as the bullet of the same shape set at text
size ("•", "◦", "▪", "▫"). Other markers are written as printed: a dash stays a dash, a check
mark a check mark, numbers and letters as they are. *Origin:* new. *Why:* office producers set
their bullets as U+25CF at a reduced size, but most reader fonts lack the geometric shapes, so
the reader's fallback font drew the disc at full size, as tall as a capital, beside every item;
"•" (U+2022) is in nearly every text font. Sizing the character down in CSS instead would sink
it below the middle of the line and leave it to each reader's fallback font. *How it could go
wrong:* a book whose large and small discs meant two different levels writes both as small
ones (their nesting still tells them apart); the text of the marker changes from the PDF's.

**W-1265 A table set across two columns stops where the columns resume.** *(New in WP-CR; S16
`cellTable`, with `frames(…, tabs)`.)* Going down from a table's caption, the caption step
stops at a row whose two or more pieces each lie in one of two side-by-side column frames and
read as prose there (W-139's prose test) and, once rows have been taken, are set in another
size than those rows (more than 0.6 pt apart, as the W-R test for the text beside a table). The frames are built for this test from body-size
lines after a tab gap too: two columns whose baselines line up are joined into one S3 row, and
every right-column line then starts after a tab, so the frames without those lines had no
right column. A single line of small print (at least 0.8 pt under body size) right under the
caption, before any cell row, is the table's head note however long it is (a units line in
brackets): it no longer ends the walk as prose. *Origin:* new. *Why:* in reports set in two
columns with a table across the page above them, every row of the two columns under the table
counted as a row of two cells, so the table took both columns' text; W-140 grew it further,
and the columns' lines were written after the table as one centred note, the two columns'
lines woven together. A long units note under the caption ended the walk before the table, so
the caption went to whatever text-like rows lay nearer. *How it could go wrong:* a table whose
cells are prose in body type set in the columns' places goes on, as before, so text in body
type that resumes under a table set in body type is still taken; a table whose later rows of prose
cells change size from its first rows ends where they start; a long
note in body type under a caption still ends the walk.

*(Changed in WP-CT.)* The walk also stops where the columns run on in the table's own size:
when, for COLUMN_FLOW_ROWS rows in a row, each row holds exactly two pieces, one in each of two
column frames, and both pieces run on into the pieces under them in their own frames (W-1268),
the walk ends before the first of those rows. A table of prose cells starts its cells side by
side and ends them with a stop, so its rows do not run on in both frames together.

**W-1266 A line drawn over a table's frame is written above it.** *(New in WP-CR; S16
`tableGrid`.)* Of the lines the frame leaves out (W-983, W-1045, W-1047), those over the
frame's top go with the lines W-1048 writes above the table, in their order; those under its
foot stay notes, written after it. *Origin:* new. *Why:* a units or source line set under the
caption and over the frame was written after the table, away from the caption it belongs to.
*How it could go wrong:* a line over the frame that is the end of the text before it (not the
table's) is written above the table, which is where it stands on the page anyway.

**W-1267 A contents entry that names a float by its caption is a float entry.** *(New in WP-CR;
S14 outline walk, S16 `candidateRef`.)* An outline entry whose title matches a block made only
of S16 caption lines on its target page (W-54's title match) is treated as a float entry, like
one that starts "Table 3" or "Figure 2": it does not make the caption a heading or point the
contents at it. A printed contents entry that takes a caption by its title (W-1146) does
not make it a heading and is left unlinked, as one that starts "Table 3" is. *Origin:*
new. *Why:* lists of tables and figures that name each by its title alone ("2. Mean values of …")
made the caption a heading, which cut it off its table and set it in the contents among the
chapters. *How it could go wrong:* a heading set in a caption's style and taken by S16 as a
caption stays out of the contents when the outline names it.

**W-1268 A line that runs on into the next.** *(New in WP-CT; S6 `runsOn` in s6-flow.ts, used by
W-1269 and W-1265.)* A line runs on into the line under it when it does not end a sentence (no
stop, question or exclamation mark, colon, semicolon or ellipsis, before any closing quote or
bracket), ends in a letter (or a letter and a comma or hyphen), and the line under it starts
with a lower-case letter followed by another letter. *Origin:* new. *Why:* two side-by-side
columns of running text are told from a table, a form or a glossary by how their lines go on:
a column's lines carry a sentence on, while labels, terms, fields and cells start each line
afresh. *How it could go wrong:* scripts with no case (Chinese, Arabic, Hindi) never run on by
this test, so the rules that use it do not fire there; a line ending in a figure or a
closing bracket mid-sentence does not count.

**W-1269 Two columns of prose with a narrow gutter.** *(New in WP-CT; S6 `flowBlocks` in
`orderFlat`; adds to W-23.)* In a block of rows where W-23 and its extensions find no gutter
(the strips W-521 and W-23's per-block search leave without one, looked at together with the
strips next to them that have no gutter or one), a run of rows that takes in a row of a strip
with no gutter is read as two columns at a gap when
- a gap of COLUMN_NARROW_GUTTER_EM or more opens on the block's first row and runs down all its
  rows, and no row's text crosses it: a row whose text reaches into the gap but leaves that much
  of it narrows the gap (the first line of a paragraph set in), down to 0.25 em under it (the
  ragged ends of justified lines); a row whose one line parts across the whole gap but for
  0.25 em at each edge, with at least the gap less 0.25 em blank, is cut there (two columns'
  lines on one baseline, joined by S3, a point closer than the gap); no row holds a float or a
  caption; blank space of STRIP_GAP_LP line pitches or more (W-23's strip gap) ends the block
  (notes set under the columns);
- COLUMN_MIN_ROWS rows or more have text on both sides, and no row has two pieces on one side
  (a third column: a table's or a form's): the block ends before such a row;
- on each side SIDE_BLOCK_ROWS of the lines are prose (PROSE_WORDS words, more letters than
  figures, or a line a sentence runs on to or from by W-1268: a narrow column in large type
  holds one-word lines; half of the lines must hold the words themselves, or a list of words
  in lower case would pass), the lines are not mostly figures, and FLUSH_SHARE of them start at the side's left
  edge or within a paragraph indent (FLUSH_TOL_EM plus 2 em) of it;
- on each side the lines run on into the next (W-1268) at least SIDE_RUN_ON_MIN times and at
  SIDE_RUN_ON_SHARE of the pairs of lines one line pitch (at most two sizes) apart;
- the two sides start afresh on different rows: when more than half of the fresh starts of
  the side with fewer share a row with a fresh start on the other side, the rows are a table
  of prose cells (paragraphs set on a baseline grid start on the same rows now and then; a
  table's cells start together nearly always).
The block is read with that gutter, left column then right, between the rows above and below
it; W-320 joins it to a block of the same gutter above or below it only when no blank space
of STRIP_GAP_LP line pitches parts them (two boxes, each in two columns, read box by box; a
block cut from its column at a row the columns share is read on with it). *Origin:* new. *Why:* a box of two columns of prose under a
paragraph that runs across it, with a gutter of about an em, ragged right and the right
column's paragraphs off the left's baselines, was read as one column: every shared row was
one S3 line, "left half right half", the two columns woven together line by line. A gutter
narrower than COLUMN_MIN_GUTTER_EM needs a column grid (W-117) or flush edges on both sides
(W-23's narrow test), which such boxes lack. *How it could go wrong:* two prose cells of a
table whose cells run on over several rows and start on different rows are read as two
columns, cell column by cell column; text in a script with no case never passes W-1268, so its
narrow columns stay woven.

**W-1270 A ragged line that reaches into the gutter is its column's.** *(New in WP-CT; S6
`overrun`, in `cut`; the mirror of W-211.)* A run that starts left of a gutter and ends inside
its blank range, no further than its middle plus a small tolerance (0.25 em, or a quarter of the
gutter, as `intrudes`), with nothing after it on its line within an em, set no larger than body type
(SAME_SIZE_TOL), does not cross the gutter: its line is the left-hand column's. This holds when
the columns of gutters already chosen are read, not in the tests that choose them (a gutter that
such lines cross is not made good by them; a title in large type ending at it spans it).
*Origin:* new. *Why:* a side column of key points
set ragged right beside a lead paragraph, against a gutter measured from the grid or the other
rows, had lines that reached a few points into the gutter; each was read as a line across the
page, cut the columns into bands, and the side column was woven into the paragraph beside it a
line or two at a time. *How it could go wrong:* a short line across the page that stops before
the gutter's middle (a heading over the left column alone) is read in the left column, which
is where it stands.

**W-1280 Where only wall time is known, there is one long cap.** *(New in WP-CU; changed in
WP-CW; since WP-GP the same cap holds in every runtime, W-1880, and what follows is why it is
long.)* A runtime that reports CPU time (`process.cpuUsage`)
kept W-94's budget of one CPU second a page and its wall-clock cap. One that
does not (a browser, where the converter runs in a Web Worker) has no budget per page: the
conversion gives up after `wallCapMs` of wall time, by default `WALL_CAP_MS` (an hour),
whatever the page count. *Origin:* new. *Why:* in a browser, wall time also counts the time
the conversion was not running: a tab left in the background, a laptop on battery or in an
energy-saving mode, other tabs and programs, and a slower engine or machine than the one the
budget was set on. A text book takes 0.1 to 0.2 s a page in a desktop browser, but an
illustrated one, whose time goes to drawing and decoding pictures, took 0.6 s a page in Chromium
on a fast machine: 60% of its budget with nothing else running, so a slower computer or a tab in
the background stopped a book that would have finished, where the person could not see why,
while the CPU budget on the command line let the same book through. *(Changed in WP-CW.)* WP-CU
made the browser's budget four times the CPU budget; that is still a limit per page, which a
slow machine or a background tab can reach on a book that would finish. The work runs on the
person's own computer, which spends nothing of anyone else's, and they can cancel it, so the
only limit left is one against runaway input, long enough that a book which is getting
somewhere finishes. *How it could go wrong:* a document that never finishes runs for an hour
before it gives up (the caller can still cancel it, or pass a shorter `wallCapMs`); the cap is
checked where W-94 checks it, so a stage that runs long between checks can overrun it.
*(Changed in WP-CY.)* The figure stage, where a picture book spent most of its time, now checks
it before each page's pictures and each float (W-1283).

**W-1281 An exception's warning says what it was.** *(New in WP-CU; `errorText` in
`src/index.ts`.)* When a conversion gives up on an exception (W-94, code `error`), the warning
the report keeps starts with the exception's name and message, then its stack. *Origin:* new.
*Why:* V8's stack starts with them, but the other engines' (SpiderMonkey, JavaScriptCore) hold
the frames alone, so an "out of memory" or "allocation failed" error there was reported as a list
of functions, and a caller could not tell running out of memory from a bug. *How it could go
wrong:* nothing in the book; the warning is a line longer.

**W-1282 A drawing's pixels are let go once read.** *(New in WP-CY; `release` in
`src/extract/pdfjs.ts`.)* Every canvas the extractor draws on (a page or region render, a
picture turned into pixels, a JPEG encoding) is shrunk to no size as soon as its pixels have been
read, in a `finally`, so an error lets them go too. *Origin:* new. *Why:* a canvas's pixel store
lives outside the JavaScript heap; while the heap stays small the garbage collector has no
reason to run, so finished drawings were kept: converting a picture book of 176 pages in a
browser held about 5 GB of memory with a heap of about 500 MB, which a phone's browser does not
survive. *How it could go wrong:* nothing in the output (the pixels are copied out before); a
platform whose canvas refuses a size of zero keeps the old behaviour (the error is swallowed).

**W-1283 The time cap in the figure stage.** *(New in WP-CY; `timeCapPassed` in
`src/index.ts`, `overTime` in `placeFigures` (S16) and `placeFloats`.)* W-94's hard cap is
checked before each page's pictures, before each table drawn as a picture and before each
float *(since WP-GP the one cap of W-1880)*. Once it is passed the conversion gives up with
`timeout`. The CPU budget itself is not checked there, as before. *Origin:* new. *Why:* drawing
regions of the page is the costliest work in a picture book, and no limit was checked during it:
a book of dense drawings spent most of its time there, and in a browser could run past the
hour's cap without stopping. Giving up was chosen over finishing without the pictures not yet
drawn: a book missing pictures is missing content (W-150), and the person keeps the PDF. Only
the hard cap, because by then the text is laid out and the book will finish: a 52-page
newsletter that spends 72 s of CPU, 20 s past its budget, all of it drawing pictures, converted
before and would give up under the CPU budget. *How it could go wrong:* a book whose pictures
take longer than the cap gives up where it used to finish after a long wait.

**W-1284 A picture drawn again at the same place is shown once.** *(New in WP-CY; `sameBox`,
`REPEAT_BOX_SHARE` in S16.)* On one page, a kept picture whose image is one already placed, in
the same box, is dropped with reason `repeat`; and a picture with no bytes of its own that
would be drawn from the page (W-65, W-132) in a box already drawn from the page is dropped the
same way. Two boxes are the same when every edge is within `REPEAT_BOX_SHARE` (1 %) of the
larger box's longest side. *Origin:* new. *Why:* layout programs stack one image several times
(a duplicate layer, a picture placed again over itself for a blend), and a drawing of the page's
region shows everything drawn there; each copy was a figure of its own, so the book showed the
same picture two or three times running, and each copy cost a full drawing of the page (10 s
each on a page of dense line art). *How it could go wrong:* two different pictures placed
exactly over one another with nothing drawn from the page between them (a before and after meant
to be read one at a time) lose the second; the ledger lists it as `repeat`, not as lost text.

**W-1290 The operator list read for a page's pictures is let go once read.** *(New in WP-DA;
`forgetOperatorLists` in `src/extract/pdfjs.ts`.)* When S16 asks for a page's pictures, the
extractor reads the page's operator list to find its images in drawing order and waits for their
pixels; that operator list is then dropped from pdf.js's page (its finished, unused entry for
that reading), while the pictures, which a cleanup of the page would close, stay until another
page is asked for. *Origin:* new. *Why:* pdf.js keeps every operator list a page was read with
until the page is cleaned up, and reading pictures and drawing the page are two readings of it,
so a page drawn after its pictures were read held its operator list twice; on a page of dense
vector art (1.4 million operators) each copy is about 275 MB of JavaScript heap, and a larger
heap also lets the browser put off collecting garbage longer. *How it could go wrong:* nothing
in the book (the list is read again if the page's pictures are asked for after another page's);
it reaches into a pdf.js field that is not part of its API (`_intentStates`), which a test checks
on the pinned version.

**W-1291 Paths are not kept between drawings.** *(New in WP-DA; `keepNoPaths` in
`src/extract/pdfjs.ts`.)* Each drawing of a page gives pdf.js a path store that keeps nothing
(the operator list's `pathCache`, which pdf.js reads before its own), so every drawing builds the
page's paths afresh. *Origin:* new. *Why:* pdf.js otherwise keeps one native `Path2D` for each
path operator for as long as the page's operator list lives, to draw the page again faster. In
a browser those are objects of the browser's own heap, which the JavaScript heap does not count:
a page of dense vector art kept 350,000 of them, about a gigabyte with what they hold, across
every drawing of the page. The pixels are the same (a path is built from the same operators);
the cost is building the paths again on a page drawn several times, a few per cent of the
drawing time. Measured in WP-DA (Chromium, a 176-page illustrated catalogue): peak memory of the
browser from about 5 GB to about 3.8 GB with W-1290; what is left at the peak is mostly garbage
of pdf.js's own drawing (a saved canvas state, a path and transform matrices for each of the
page's paths), which the browser collects only when its heap limit is reached, about a gigabyte
on a desktop. *How it could go wrong:* a page drawn many times costs more CPU; like W-1290 it
uses a pdf.js field outside its API (checked by a test).

**W-1292 Pictures kept for a second ask are not copied.** *(New in WP-DB; `SourceCache` in
`src/extract/cache.ts`; changes W-1256.)* The store of W-1256 copied every answer twice, once
when keeping it and once for each ask, so that a caller writing into the pixels could not change
what the next one got. Now only raw drawings (`raw: true`, the ones S16 masks and trims) are
copied; pictures and encoded drawings (PNG, JPEG) are kept and handed out as they are. *Origin:*
new. *Why:* no caller writes into a picture's pixels or an encoded drawing (S16 makes a new
array for any picture it crops, turns, masks or scales), and the copies were the largest
transient allocations of a book of big pictures: a 4961 × 3508 picture is 70 MB of pixels, and
the store made a copy of it when keeping it and another for each ask. *How it could go wrong:* a
future caller that writes into a picture's pixels would change what a later ask gets; a test
checks that a raw drawing is handed out as a copy and a picture as kept.

**W-1293 Pixels are moved, not walked, where they can be.** *(New in WP-DB; `toRgba` and
`imageDataOf` in `src/extract/pdfjs.ts`.)* A picture pdf.js hands over as three bytes a pixel
is widened to four by writing each pixel as one 32-bit word (on a little-endian machine, which
every browser and Node platform is; the byte loop stays for any other); a JPEG is written by
giving the canvas an `ImageData` over the pixels themselves, where the platform has one,
instead of making an empty one and copying the pixels into it. *Origin:* new. *Why:* in Node
pdf.js hands pictures over as three bytes a pixel, and widening a picture of tens of megapixels
byte by byte was a noticeable share of reading it; the empty `ImageData` was a second full-size
copy of every photo written as JPEG. *How it could go wrong:* nothing in the output (the same
bytes in the same order; a test of the extractor's pictures covers it).

**W-2020 A page is read once for its pictures and its drawing.** *(New in WP-HJ; `openDrawing`
in `src/extract/pdfjs.ts`; changes W-1290.)* When a page's pictures are asked for, the page is
first opened the way pdf.js draws it, by a drawing that leaves every operator out, and the
pictures are found in that operator list. The list stays on the page, so the check drawing of
the page (W-132) uses it and its decoded pictures. pdf.js joins some operators of a drawing into
one (a run of small inline pictures), so the list counts only when it holds as many pictures as
the page was first read with, each with its pixels; otherwise the page is read without drawing,
as before. *Origin:* new. *Why:* pdf.js keeps a page read for its operators apart from a page
read for drawing, and decoded every picture again for each. *How it could go wrong:* nothing in
the book, since the pixels come from the same decoder; the list now stays until another page's
pictures are asked for, one copy of it as with W-1290, and it is found through a pdf.js field
outside its API (`_intentStates`), which a test checks on the pinned version.

**W-1294 A part of a page is drawn with the operators that reach it.** *(New in WP-DB;
`renderPage` and `reaching` in `src/extract/pdfjs.ts`, `PARTIAL_DRAW_MARGIN`.)* The first
drawing of a whole page (S16's check drawing, W-132, or the cover) asks pdf.js to record where
each operator draws (`recordOperations`): a box per operator, in 256ths of the page rounded
outwards, and for an operator that only sets state (a save, a transform, a clip, a colour) the
union of the boxes of every drawing that uses it. A later drawing of a part of that page (a
figure's crop, a float, a table) passes pdf.js a filter (`operationsFilter`) that skips every
operator whose box lies wholly outside the part, padded by `PARTIAL_DRAW_MARGIN` (2%) of the
page on each side, and operators that draw nothing; a page not yet drawn whole is drawn in full,
as before. A record is kept only from a whole drawing that finished and covers every operator of
the page (`keepWholeRecord`): pdf.js also keeps the record of a drawing that failed part way
(in a browser worker, a page whose drawing needs the document's DOM fails), with every operator
it never reached marked as drawing nothing, and a crop filtered by it lost nearly everything. pdf.js's own viewer draws its zoomed detail views this way. *Origin:* new. *Why:*
pdf.js runs every operator of a page whatever part of it the canvas shows, so a crop of a page
of dense vector art cost as much as the whole page: in a 176-page illustrated catalogue, one
page of 1.4 million operators was drawn four times at 11–16 s each, and its three crops now run
164,000 to 716,000 of its operators and take 1.3 to 9 s. A skipped operator draws nothing in the
part, and a state operator is skipped only with all the drawings that need it, so the crops are
the same, byte for byte (checked on that page's crops, the open sets and the scoreboard: the
same EPUBs in Node). In Chromium, one book of six (the catalogue) had two crops of that page
differ by at most 10 of 255 in a few hundred pixels of a million (anti-aliasing; the same crop
drawn alone in Chromium, filtered or not, is identical), and the other five gave the same
EPUBs. *How it could go wrong:* an operator whose recorded box leaves out some of what it
paints (pdf.js leaves out a mitred line's sharp corner past half the line's width) would be
missing from a crop it reaches only by that corner, past the 2% margin; recording costs a
little time and memory on the whole drawing (about 4 bytes an operator, kept with the page
until it is let go); the option is pdf.js's, whose API may change (a test checks the pinned
version).

**W-1295 Pages draw in a browser worker as they do in Node.** *(New in WP-DH;
`workerFilterFactory` in `src/extract/pdfjs.ts`.)* Where there is no document (a browser's Web
Worker), the extractor hands pdf.js a filter factory that makes no filter: every kind it asks
for is "none". *Origin:* new. *Why:* pdf.js draws four graphics-state features with SVG filters
it adds to the page's document: transfer functions (`TR`, `TR2`), luminosity soft masks, alpha
soft masks with a transfer function, and knockout groups seen through less than full opacity
(the last only where the canvas takes filters, as a browser's does). A worker has no document,
so each such drawing threw (first on the document's URL, then on `createElementNS`), and the
drawing was lost: the cover, W-132's check drawing and every crop of that page. Fonts were
already safe (`disableFontFace`), and canvases come from the extractor's own worker factory. With no filter, pdf.js takes the path
it takes in Node, where its own factory makes none either: the same tables applied to the pixels
by hand. Measured on 332 PDFs of the open sets (every one of 1,400 whose bytes name one of the
features, a fixed sample, and controls), converted in Chromium and in Node: 124 PDFs had a
drawing fail (170 pages; 59 books lost their cover), and 163 of 294 EPUBs matched Node's (same
files and text, pictures within 6 of 255 on average); after, no drawing failed and 272 matched,
the 122 EPUBs that changed all came closer to Node's, and the files Node made that the browser
did not fell from 1,003 to 67. Node's output is unchanged (it never used a filter). *How it could
go wrong:* the hand-applied path is slower than a filter on large pages with a transfer
function; a later pdf.js may ask the factory for a kind of filter this one does not have (a
test lists the kinds and checks every feature page draws).

**W-1296 A browser decodes JPEGs as Node does.** *(New in WP-DJ; `pdfjsExtractor` in
`src/extract/pdfjs.ts`.)* The extractor opens every document with pdf.js's
`isImageDecoderSupported` off, so a JPEG (`DCTDecode`) picture is decoded by pdf.js's own
decoder, as it is in Node (where the option is off already), never by the browser's
`ImageDecoder`. *Origin:* new. *Why:* the browser's decoder rounds and upsamples differently, so
the same picture came out with other pixels, and the checks that look at pixels could decide
otherwise: a picture whose colours sit near the line between a photograph and a drawing was
written as a PNG in one and a JPEG in the other (2 of 294 EPUBs compared), and W-132's checks
and crops carried small differences. Pictures pdf.js still hands over as bitmaps (it does so
where `OffscreenCanvas` exists) are read back through a canvas, which keeps their pixels; turning
that off too changed no file, text or picture size in the 22 EPUBs that differed and would hand
every picture over as bytes in the worker's memory, so it stays on. Node's output is unchanged. *How it could go wrong:* pdf.js's
decoder is slower than the browser's (a 349-page book of plates took 59 s instead of 47 s
in Chromium, though its peak memory fell from 1.8 GB to 1.4 GB; five other picture books moved by
under 3 s); a later
pdf.js may rename the option (the package pins pdf.js's exact version).

**W-1297 A browser draws and measures Helvetica as Node does.** *(New in WP-DJ;
`BundledDataFactory` in `src/extract/pdfjs.ts`, `assets/liberation/`.)* When a PDF uses Helvetica
or Arial without embedding it, pdf.js asks for its Liberation Sans files; in a browser build the
extractor now serves Liberation Sans 2.1.5 (Regular, Bold, Italic, Bold Italic; SIL Open Font
License 1.1) from `assets/liberation/`. *Origin:* new. *Why:* the browser build shipped only the
Foxit Type 1 fonts, because pdf.js's own Liberation files (1.07) are under the GPL with a font
exception. Without them pdf.js draws Helvetica with the Foxit sans, whose glyphs and widths
differ, so a page's drawing differed from Node's wherever such text sat in a chart or figure (crops
off by 1 to 10 pixels, pictures that differ by up to 4 of 255 on average), and text whose width
pdf.js measures from the font fell into other lines and chapters (one article's chapters split
at other places). Liberation 2.1.5 keeps 1.07's metrics: in Node, swapping it in for 1.07 changed
no text, no file and no picture size on 22 PDFs that use these fonts (pictures within 0.08 of
255 on average). Measured with W-1296 on 294 PDFs converted in Chromium and in Node: browser EPUBs matching Node's (same files and text, pictures within 6 of 255 on average) went from 272 to 282, those whose text differs from 12 to 5, pictures that differ from 6,124 to 4,951, and none came further from Node's. Node's output is
unchanged (it reads pdf.js's files). *How it could go wrong:* the four files add about 1.6 MB to
a browser build's assets, fetched only when a PDF asks for them; Times and Courier still come
from the Foxit fonts in a browser (pdf.js asks for Liberation only for the sans faces).

**W-1298 Author blocks side by side over a title page's columns.** *(New in WP-DN; S6
`sideBySideHeads`.)* On the front-matter pages, when a band (the title) is followed by a band of
columns, and every column opens with a block of lines no wider than `SIDE_HEAD_SHORT` of the
column, all above the first full line of any column, starting on one row (within the largest
first line's size) and ended by a blank of at least `SIDE_HEAD_GAP` times their own largest size,
the blocks (up to `SIDE_HEAD_MAX_LINES` lines each) become a band of their own, read left to
right, before the columns. *Origin:* new. *Why:* a two-column paper set its authors side by side
under the title (name, university, mail), each block at the top of a column; the left one stayed
with the title, the right one was read as the first lines of the right column, so it came out in
the middle of the introduction, after the left column's last line, splitting a paragraph that
runs on into the right column. As a band of its own, W-128 makes both blocks one byline and S12
joins the paragraph again. *How it could go wrong:* a column that opens with short lines of its
own (a list, a short heading) with a big blank under it, beside another column doing the same on
the same row, would be read before both columns.

**W-1299 A cedilla drawn back under the letter before.** *(New in WP-DN; S2 `hangingAccent`.)*
An item that opens with a cedilla or ogonek, on the baseline of the item before and starting
inside that item's box, puts the mark on that item's last letter when Unicode has the accented
letter; a space right after the mark is dropped when a lowercase letter follows. Not in maths
fonts. *Origin:* extends W-116 (which composes a mark inside one item). *Why:* TeX draws "\c{S}"
as the letter, then the cedilla moved back under it, and the text layer started a new item at the
mark, with a space for the step forward after it: "Berfin S¸ ims¸ek" for "Şimşek". *How it could
go wrong:* a word that ends in such a letter, followed by a word in lower case, loses the space
between them (the space after the mark can't be told from the extractor's own without glyph
widths). Independent of W-11/W-12's raised-accent joins in S3: this one runs in S2, on items.

**W-1300 TeX symbol codes.** *(New in WP-DN; S2 `texSymbols`.)* In a Computer Modern symbol
font (CMSY, CMBSY: TeX's OMS encoding) the characters "6", "7", "<" and "=" are the codes of the
negation slash, the maps-to stem, ℜ and ℑ (the fonts have no glyph for those ASCII
characters): they become U+0338 (which W-12 turns into "≠", "∉" and so on), "↦" (the arrow drawn
after the stem is dropped), "ℜ" and "ℑ". In Computer Modern maths italic (CMMI, OML) "`" is ℓ.
*Origin:* new. *Why:* those glyphs have names no Unicode list knows, so the text layer gave
their codes: "for i 6= j", "x 7→ f(x)", "<[g(z)] ≥ 0", "lengthscale `". *How it could go wrong:*
a font named like Computer Modern's symbol font that carries another encoding.

**W-1301 Fractions set in a line.** *(New in WP-DN; S3 `scriptFractions`, `CleanRuns.bars`.)*
A group of scripts (W-12) holding both raised and lowered runs is a fraction when a level rule
(a painted path at least three times as wide as it is tall) runs between them: under every
raised run's foot, over every lowered run's top (within a quarter of their size), between their
baselines, its ends within `BAR_END_EM` of the group's. The group becomes one run on the line's
baseline: "numerator/denominator", a term of more than one word or sign in brackets.
*Origin:* new. *Why:* TeX's text-style \frac sets its terms small, high and low, so W-12 took
them for a superscript and a subscript stacked over one place and wrote the subscript first:
"T = N1 TrK" for "T = 1/N TrK", "γ = NP" for "γ = P/N", in every such paper. *How it could go
wrong:* a term's own scripts are written flat inside it ("digi/(1+digi)"); a fraction whose terms
are not smaller than the text (display style in a line) is still not read.

**W-1302 A web page with no title is named by its opening line or its site.** *(New in WP-DM;
html-to-epub, `boldOpener` and `resolveMetadata` in `packages/html-to-epub/src/metadata.ts`.)*
When a web page has no title in any source (JSON-LD, OpenGraph, Twitter or citation tags,
`<title>`, an h1, Readability's title), the article is named, in order: by the page's first text
block when it is one short line that is bold or strong as a whole and stands on its own (2 to 12
words, at most 90 characters, no second sentence, no link, the page going on after it; not in
navigation, a header, a footer, an aside, a form, a list, a table, a heading or a hidden or
cookie box; not a byline, a date, a label ending in a colon, an advertisement or a cookie or
consent line; one closing full stop dropped); else by the site's name from metadata; else by
the page's host without "www."; only then "Untitled article". *Origin:* new. *Why:* a one-page
notice whose headline is `<p><strong>…</strong></p>` and that has no `<title>` was saved as
"Untitled article", which says nothing in a library or on a reader's shelf. *How it could go
wrong:* it only runs when every other source is empty, so it never replaces a title; a bold
first line that is not a headline (a short warning) can still name the book, which is no worse
than the host's name.

**W-1310 Promotion pictures marked on the page as saved.** *(New in WP-DL; html-to-epub,
`markPromoPictures` in `packages/html-to-epub/src/preclean.ts`, run right after the page's
addresses are fixed.)* Two kinds of picture are marked before Readability and figure making take
the page's boxes apart and lose their class names: a badge laid over another picture (no alt
text, its own class naming it a badge, sticker, ribbon or endorsement, another picture in its
figure or box), even inside a captioned figure; and a picture outside a captioned figure within 4
boxes of one whose class or id names a promotion (promo, promotion, sponsor, podcast, newsletter,
subscribe, subscription, sign-up, jobs, careers, as a word or inside a camel-case name), every box
on the way holding 300 characters or fewer. W-1311 drops them. *Origin:* new. *Why:* a deal badge
over a news photo, a podcast's logo in its tools box and a newsletter sign-up's art came out as
the article's pictures. *How it could go wrong:* a real picture in a small box named for a
newsletter (an issue's cover) goes; a box with a longer text or a caption keeps its picture.

**W-1311 Promotion pictures dropped after extraction.** *(New in WP-DL; html-to-epub,
`dropPromoPictures` in `packages/html-to-epub/src/preclean.ts`.)* After extraction, never the
page's lead picture: a picture marked by W-1310 goes, with the boxes left holding nothing else;
a figure it leaves with only a caption goes too when that caption repeats another one's or only
credits a picture ("(Image credit: X)", "Photo: X", "© X", 80 characters or fewer). Then, outside
captioned figures: a heading that is only a picture becomes its alt text, or goes when it has
none; a picture-only link to the site's own sign-up page (its path ends in `/subscribe`,
`/newsletter`, `/signup` or `/join`) goes; and related-story cards lose their pictures: two or
more within 3 boxes of each other, each in a link to another page of the same site (not the page
itself, not its home page, not a picture file) whose words, or those of a link beside it to the
same page, are a headline of three or more words, in an item of 60 words or fewer. The cards'
headlines stay. *Origin:* new. *Why:* a section's logo, a "free recipe book" banner and rows of
latest-story thumbnails were kept as pictures of the article. *How it could go wrong:* a roundup
whose items are short and link to the site's own pages loses its pictures (an item with a longer
description keeps them); a promotion with no such markup (an advertisement linked only by
tracking codes, a banner reused across the site) stays.

**W-1312 A helpline box is kept.** *(New in WP-DL; html-to-epub, `contactList` in
`packages/html-to-epub/src/preclean.ts`.)* A box among the paragraphs with a heading over a list
of two or more items, each with a phone number of 6 or more digits outside its links, is kept
though its names are links (up to 0.7 of its text), and its list is not cleaned as links.
*Origin:* new. *Why:* "If you or someone you know needs help" with its helplines was dropped as a
box of links. *How it could go wrong:* a list of offices with numbers under a heading is kept,
which is still the page's text.

**W-1313 A partner credit line is weighed as a note.** *(New in WP-DL; html-to-epub,
`CREDIT_LINE` in `packages/html-to-epub/src/preclean.ts`.)* A line that says where the story
comes from ("This story is produced by X in collaboration with Y", "originally published by",
"republished from") is weighed as a note: its partners' names are links, and they may hold up to
half its text. *Origin:* new. *Why:* such a line was dropped as links. *How it could go wrong:* a
boilerplate republishing line is kept, which is still text of the page.

**W-1314 A multiple-image box keeps its title.** *(New in WP-DL; html-to-epub, `figureGroups` in
`packages/html-to-epub/src/preclean.ts`.)* A frame of two or more captioned figures under a
title line of its own (within 3 boxes above a figure made from a caption, no heading, paragraph,
list or table and no other picture, a title of 150 characters or fewer) becomes one figure of the
figures with the title as its caption. *Origin:* new. *Why:* a wiki's multiple-image box lost its
title, which Readability dropped as links, and its figures moved after the next heading.
*How it could go wrong:* a frame whose first line is not a title (a credit) captions the group,
which keeps its words.

**W-1315 A labelled picture's list of parts is prose.** *(New in WP-DL; html-to-epub,
`describedItem` in `packages/html-to-epub/src/index.ts`.)* A run of three or more sibling boxes
of one class, each naming a part, often by a link, and describing it in a sentence of three or
more words, with no form, button or heading, links under 0.3 of the run's text and under half of
each box's, is kept as prose, each box's description with it. *Origin:* new. *Why:* an
interactive picture's numbered parts and their descriptions were dropped as links. *How it could
go wrong:* a row of cards each with a sentence of description is kept; story cards are mostly
links and stay out.

**W-1316 Each notes list keeps its own title.** *(New in WP-DL; html-to-epub,
`packages/html-to-epub/src/footnotes.ts`.)* When the notes come from two or more lists each under
a short title of its own (the last heading inside the list's box before its first note, or one
straight before the box), each list keeps its title, in the page's order: under the notes'
heading as subheadings, or as the headings themselves when one of them is that heading.
*Origin:* new. *Why:* a wiki's "Notes" and "Sources" lists came out under one heading and lost
the second title. *How it could go wrong:* a page whose lists carry repeated short titles shows
them repeated.

**W-1303 Fractions whose terms reach over and under their line.** *(New in WP-DO; S3
`stackedFractions`, before rows are built.)* A level rule (W-1301's bars, inner ones first) is a
fraction bar when small runs sit just over it (their foot within `TERM_GAP_EM` of it) and just
under it (their top within `TERM_GAP_EM`), all within its span, its ends within `BAR_END_EM` of
theirs, at most `STACKED_MAX_CHARS` characters in all, and a larger run (by the script ratio)
stands beside it, left or right within its own size, its box across the bar's height. The terms
become one run, "numerator/denominator" (a term of more than one word or sign in brackets; a
term's runs read left to right, a space where they stand apart), on that neighbour's baseline
and at its size, so it joins the neighbour's line. *Origin:* new. *Why:* a text-style \frac with
a long denominator ("1/(λ + 1/γ 1/N Tr K)") reaches nearly to the lines above and below: W-11
gave the numerator to the line above as a subscript ("Proof.₁"), the denominator's last word to
its own line as subscripts and the rest to a small line of its own, and W-1301, which needs both
terms in one line, never saw it. *How it could go wrong:* a small table under a rule with a
larger label beside it; the larger neighbour, the term gap and the bar's span keep that rare.

*(Changed in WP-DO, second part.)* A term's own scripts, smaller than the terms, join it when
they hang past the terms' band by at most `SCRIPT_REACH_EM` of the terms' size, within the bar's
span ("wᵢ" under a bar: "1/(1 + dᵢ/P wᵢᵀ B⁻¹ wᵢ)" rather than the "i"s left as lines of their
own). And the line the fraction joins is that of a letter or sign beside the bar: a run of
brackets and bars only (`DELIMITER_ONLY`) is taken only when nothing else stands there, as a big
bracket's glyph sits on a baseline of its own, high in the line ("θ = 1/√P (1/P W K …" had
"1/P" moved to the end of the line above).

**W-1304 Marks in a title page's author line.** *(New in WP-DO; S15 `authorLines`, S16
`markTitleBlocks`.)* Up to `AUTHOR_MAX_BLOCKS` paragraphs right after the book's first heading,
on its page (a front-matter page), that carry raised marks and read as a line of names without
them (W-126's test) are the author lines. Their marks never take a note link, and a note on that
page whose marker is one of their marks ("*", "1", "2") is an affiliation: it is not linked or
counted (W-73), and stays small text at the page's foot. When the title found by W-89 is a
heading (S14 made it one), the author group right under it still becomes W-128's byline, with
its marks as plain superscripts (not bold, not linked) and its alignment from its lines or, when
each block is centred, centred. *Origin:* new. *Why:* conference papers set the authors in one
bold line with affiliation marks and the affiliations at the first column's foot: the line came
out a bold centred paragraph, and one mark was linked as a note reference (the note then linked
to the next "2" in the text, an exponent, once the author line was skipped). *How it could go
wrong:* a real footnote on a title page whose number is also an author's mark stays unlinked.

*(Changed in WP-DW, W-1455.)* The affiliations are no longer left as small text: each part of the
page's foot that opens with an author mark becomes a note after the author line, linked from the
mark's first place in it.

**W-1305 Run-in heads shown run in.** *(New in WP-DO; S14 W-138, W-141, W-54's run-in cut;
EPUB writer.)* A head cut off the start of its paragraph keeps its heading (the contents and its
level), with the class `run-in`; the stylesheet of a book that has one sets such heads
`display: run-in` at the text's size with a space after them, so readers that know run-in
(KOReader) show "Setup. The model …" as printed, and others a bold line of text size just over
its paragraph. Books without run-in heads keep their stylesheet byte for byte. *Origin:* new.
*Why:* "General Wishart Matrices. Our analysis …" came out as a heading on a line of its own, set
large, between two paragraphs of a section.

**W-1306 A column beside a column is level with it.** *(New in WP-DO; S16 `frames`.)* A frame
(a run of body-size lines with one left and one right edge) inside a fuller one is dropped as a
run of short lines unless a sibling frame stands beside it: that sibling must now also be level
with it, some line of the one sharing at least half its height with a line of the other. Real
columns set side by side always have such lines; paragraph ends at the margin and a stack of
display rows set in the column's middle each lie on rows of their own, one under another.
*Origin:* new. *Why:* in a one-column appendix, displays of body size and about 12 em wide
("|E[(A(z))ᵢᵢ] − (Ã(z))ᵢᵢ| ≤ c/P", three or more of them) made a frame of their own, which the
paragraph ends at the left margin kept alive as its "sibling column"; each display then filled
its own frame, was not narrower than its column, and W-92 left it as loose text: the bars' pieces
and the denominator became stray one-sign paragraphs. *How it could go wrong:* two columns whose
lines never share a height (different leading on every line, set off by half a line) lose the
narrower one when a full-width frame holds it; such a page's columns are also wider than a run
of short lines, and the full-width frame must have more lines than the column.

**W-1330 A link lands on the block its text names.** *(New in WP-DQ; S18 `destinationHref`,
`namedBlock`; the extractor keeps a named destination's name.)* Every link naming the same
destination (by its name, else its page and point) pools its anchor texts. Where the destination
has an x (XYZ), the block holding its y is looked for first among the blocks across that x, when
the page has blocks beside them (columns: level in height and apart across, so a display picture
under a one-column paragraph, its number at the margin, makes none; a block with none beside it, such as a figure across both columns, is in every
column, and a picture set in from its column's edge by up to a quarter of its width is across
it). With no block holding the y, the nearest block starting below it is taken, not the first in
reading order (which in columns may be the foot of the other column). Then, among the blocks at the destination's height
(holding its y, or starting up to `NAME_BELOW_LP` below it; never a rule or a gap), the one whose
first `NAME_HEAD_CHARS` characters match the pooled texts best wins over the block the height
alone picked, if it matches strictly better and no other ties with it: two points for each surname
(a word of two letters or more, accents folded, not "et al.", "and" or a kind word like
"Section"), one for each year, three when the block opens with the label ("3.1.", "C.2.",
"[12]", "Lemma C.4."). *Origin:* new. *Why:* a two-column paper's destinations were FitH, a page
and a height only; the block holding that height was taken in reading order, so every reference in
the right column took a citation of the left column's entry at that height, and a section head in
one column took the other column's paragraph: 21 of 34 cited works and 12 section links went to
the wrong block. *How it could go wrong:* a link whose text names another block at the same height
better than its own target (an entry citing an author whose own entry sits beside it, linked by a
bare year) moves there; only blocks within a few lines of the destination are weighed.

**W-1331 A link opening its line is placed after the line above.** *(New in WP-DQ; S18
`anchorInBox`.)* When fewer than `LINE_START_CONTEXT` characters stand before a link on its line,
the context W-103 matches before the anchor text starts with the nearest line above in the same
column (overlapping it across). *Origin:* changes W-103's occurrence match. *Why:* "(…Belkin et
al., 2018; …;" / "Belkin et al., 2019…": the second line's link had no context, so it took the
first "Belkin et al." in the block, and the first line's link then took the second: the two
links were swapped. *How it could go wrong:* a line above in another block gives a context the
block lacks; the shorter contexts W-103 tries next are as before.

*(Changed in WP-DW, W-1458.)* Before no context at all, the words of the link's own line are tried.

**W-1332 A figure or table number goes to the float.** *(New in WP-DQ; S18 `captionedFloat`.)*
A link whose text is a number (with an optional letter, in brackets or not) after "Figure",
"Fig." or "Table" goes to the float whose caption opens with that kind and number on the
destination's page. An attached caption takes precedence over a paragraph starting with
the same label. The paragraph containing the annotation cannot serve as its own caption.
*(Changed in WP-FR.)* Keep an existing panel target unless its caption names the opposite
kind of float and an attached caption on the same page matches both kind and number.
A separate caption names the float before it for figures or after it for tables. An
uncaptioned picture before the caption can be the diagram itself even if its grid was
classified as a table. A neighbour with its own different numbered caption cannot take
the link. In that case keep the separate caption. A destination already on a picture stays.
*Origin:* changes W-103's equation-number rule. *Why:* "Figure (2b)" landed on the "(a)"
sub-caption under the figure, and a "Figure 3" could have gone to
equation (3) on that page. *How it could go wrong:* a caption that does not open with its kind
and number is not found, and the destination is kept.

**W-1333 An elided particle opens a reference entry.** *(New in WP-DQ; S16 W-115's
`AUTHOR_START`.)* An author-year entry may open with a surname after "d’" or "l’" ("d’Ascoli,
S."). *Origin:* changes W-115. *Why:* the entry opened in lower case, so it was taken for the
turnover of the entry above and merged with it. *How it could go wrong:* a turnover line that
opens with such a word and a comma at the entries' own left.

**W-1334 A numbered turnover in an author-year list.** *(New in WP-DQ; S16 `markRange`.)* A
one-item numbered list right after an entry that opens with an author and has no number of its own
is that entry's turnover: its marker and text join the entry. *Origin:* changes W-115. *Why:* a
DOI's last part opened a line ("1083. URL http://…") and S10 made it a numbered list of one item.
*How it could go wrong:* a list mixing unnumbered and numbered entries loses the number's list.

**W-1335 A bold run-in head after a full line.** *(New in WP-DQ; S9 `boundarySignal`,
`runInHead`.)* A line that opens with one to `RUN_IN_WORDS` bold words, the first capitalised,
ending in a full stop or colon and followed by regular text, starts a paragraph when the line
before ended a sentence and neither is wholly bold. *Origin:* adds to W-36 (c). *Why:* in papers
with no paragraph indent, "…with γ = P/N fixed." filled its line to the margin, so "Lemma C.2.
For any…" read on in the same paragraph, and a link to Lemma C.2 landed on the text before it.
*How it could go wrong:* a bold phrase ending a sentence at the start of a line inside a
paragraph ("**Never.** Do it again") starts one.

**W-1336 A display kept as text starts no column.** *(New in WP-DQ; S16 `insertAt`, W-80.)*
W-80 keeps a short line left of a float ("Thus,", "and") out of the float's column when a column
starts between them. A start now counts only for a block of two or more lines or one whose left
edge another block on the page shares (within `COLUMN_START_TOL`); a gap, a centred line and a
lone line at a start of its own (a display row S9 kept as text) start no column. *Origin:* changes
W-80. *Why:* in a one-column proof, a centred display set as text at x = 95 sat between "Thus,"
(at the margin) and the display picture after it, so "Thus," and "Since" were read as in another
column and both displays went after both lead-ins: each display followed the wrong sentence.
*How it could go wrong:* a second column of one single line, whose start no other block shares,
no longer keeps a short line of the first column away from a float beside it.

**W-1337 A figure's panels and their labels stay together.** *(New in WP-DQ; S16
`panelsTogether`, `panelLabel`.)* (1) Two figures side by side, level top and bottom within B,
less than `FIGURE_PAIR_GAP_EM` × B apart with no text between them, one with a caption that runs
under both and the other with none, are one figure. (2) Text set sideways beside a figure, across
its height and within `ROTATED_LABEL_REACH_EM` × B of its side, and filled shapes smaller than
2 B there (labels drawn as glyph outlines), are drawn into its picture. (3) Short blocks (at most
`PANEL_LABEL_LINES` lines) read just before a figure's caption, under the picture and above the
caption, across it ("(a) Ridgeless vs. Ridge", "(b) Variance") go into the caption's first line,
left to right, row by row. *Origin:* new. *Why:* a grid of eight plots in two columns became two
pictures a third of the screen wide, its four row labels ("λ = 10⁻¹" …, set sideways) were lost
(S2 sets sideways text aside, W-04) and its y labels were cut to a dot; three panel labels read
before their picture in the order a, c, b. *How it could go wrong:* two separate figures side by
side, one captioned under both and one not, become one picture; a small mark beside a figure
(a bullet, a margin glyph drawn as a shape) is drawn into it.

**W-1338 A list item runs on at the top of the next column or page.** *(New in WP-DQ; S12
`itemRunsOn`, `listRunsOn`.)* When a list ends its column or page and its last item stops short of
a sentence's end, a paragraph opening the next in lower case, every line at the item's text indent
from its own column's left, is the rest of that item; a list of the same marks right after it, or
opening the next column at the list's indent, goes on with the list. (Changed with W-2086) Where the
items are set as paragraphs, their marks set in and every later line at the margin, the rest of the
item has all its lines at the margin; after a full line it may open with a capital or a number.
*Origin:* adds to W-47, which
joined paragraphs only. *Why:* "…As a con-" ended an outline's item at the foot of a column and
"sequence (Corollary 4.3), …" became a block quote outside the list; a contributions list that
turned the page was two lists with the page's footnotes between them. *How it could go wrong:*
an indented block quote opening a page in lower case after a list whose last item has no stop.

**W-1339 Alignment from lines that show it.** *(New in WP-DQ; S9 `attributes`, W-39.)* A
paragraph is centred only when some line is clear of both edges of its frame, not only the left:
a full line set a little in (a sign hanging into the margin) shows no centring. A lone line wider
than `RIGHT_LONE_SHARE` of the measure is not set right: lines set right are short. *Origin:*
changes W-39. *Why:* a justified paragraph whose third line started 2 pt in was centred, and a
list item's run-on line after a display, at the item's indent and full to the margin, was set
right. *How it could go wrong:* a centred paragraph whose every line fills the measure but one,
and that one starts in but ends at the edge, is not centred (it reads the same).
**W-1320 A caption line said twice in a row is said once.** *(New in WP-DP; html-to-epub,
`dropRepeatedCaptionLines` in `packages/html-to-epub/src/sanitize.ts`, run on the finished
body.)* When a line repeats, word for word (ignoring case and punctuation), the line just before
it, and one of the two is a caption (a figure's caption or a caption paragraph) or both are a
picture credit of 80 characters or fewer ("(Image credit: X)", "Photo: X", "© X"), the second goes;
lines of 400 characters or more are left alone. *Origin:* new. *Why:* the same caption came out
twice: a page that prints a figure's caption again as the next paragraph, a lead picture given
the page's caption beside the page's own caption line, a figure flattened with its caption copied.
*How it could go wrong:* a caption followed by a paragraph that really says the same words loses
that paragraph, which only repeats it; two equal prose lines are never touched.

**W-1321 The headline repeated as the body's first line goes.** *(New in WP-DP; html-to-epub,
`markTitleLines` and `dropTitleEcho` in `packages/html-to-epub/src/preclean.ts`.)* On the page as
saved, an element whose class or id names a title, headline or heading (300 characters or fewer,
no block or picture inside) is marked inside itself, since Readability's rewrapping drops its
class. After extraction, the first block of the body with text (passing over pictures and empty
boxes) goes when its words equal the title's (ignoring case, punctuation and a closing full stop)
and it is a heading, bold or strong as a whole, or marked as a title. *Origin:* new. *Why:* pages
whose headline is a styled box inside the article showed it twice, once as the book's title and
again as the first line. *How it could go wrong:* a first paragraph that only starts with the
title's words is never touched, nor a plain paragraph or a table's cell equal to it.

**W-1322 A sponsor's message loses its pictures.** *(New in WP-DP; html-to-epub,
`sponsorPictures` in `packages/html-to-epub/src/preclean.ts`, marked on the page as saved and
dropped by W-1311.)* After a line of 50 characters or fewer that only says what follows is paid
for ("Sponsored", "A message from our sponsor", "Brought to you by", "Sponsors"; not
"Advertisement", which labels ad slots that are often empty), the uncaptioned pictures in the
next two blocks, before the message's text, go (its banner, its
logos), and the addresses on other sites that the next six short blocks link to (each of 1,000
characters and 6 pictures or fewer, up to a rule, a heading after the text, or a picture after
the text) are the sponsor's: a picture-only link to one of them anywhere on the page goes too.
The message's words stay. *Origin:* new. *Why:* a newsletter's sponsor banner, at the top, in its
message and at the foot, and a podcast's row of sponsor logos came out as the article's pictures;
the only mark on the banners was the sponsor's link. The look stops at once when the block
after the label is empty (a slot whose message did not load). *How it could go wrong:* an
uncaptioned picture of the article right after a sponsor's label whose message is missing goes.

**W-1326 An advertisement named by its alt text goes.** *(New in WP-DP; html-to-epub,
`sponsorPictures`.)* An uncaptioned picture alone in a link whose alt text ends with "AD",
"advert", "advertisement" or "sponsored" goes. *Origin:* new. *Why:* an advertisement placed in
the text by an ad plugin, its only mark its alt text, was kept. *How it could go wrong:* a linked
picture whose description ends with the era "AD" goes.

**W-1327 A "follow us" banner goes.** *(New in WP-DP; html-to-epub, `sponsorPictures`.)* An
uncaptioned picture alone in a link to a social network's profile or channel page (a channel,
an `@name` or a bare name, not a video, a post, a search or a share; no query but tracking)
goes. *Origin:* new. *Why:* a news site's "join our
channel" card was kept in the text. *How it could go wrong:* a portrait linked to its subject's
profile goes when it has no caption.

**W-1800 What a short link leads to: a note, or a part of the text.** *(New in WP-GF;
html-to-epub, `isNote` in `packages/html-to-epub/src/footnotes.ts`.)* A paper links the numbers in
"Section 3", "Fig. 1", "Theorem 2" and "(4)" as it links its references. Whether the target is a
note is told from the target and the link together. A heading, figure, table, caption, or a
numbered statement or equation is no note, unless it is marked as one. An empty anchor before such
a block is that block's. A box that holds a heading is a part of the text unless the link is marked
as a note's; one that holds a figure, table or picture is, unless link or target is marked. A bare
number that is not raised needs a target marked as a note, or one that links back or opens with
that number. *Origin:* new. *Why:* whole sections, figures and theorems of papers were moved into
the notes and left out of the text. *How it could go wrong:* a site that marks neither its links
nor its notes, and prints no number at the note, keeps its notes as a list in the text.

**W-1801 A list of notes keeps the page's order.** *(New in WP-GF; html-to-epub, `wholeList` and
`noteList` in `packages/html-to-epub/src/footnotes.ts`.)* A list whose every item is marked as a
note or a reference is written whole and in its own order, the entries nothing cites included. Lines
between its notes that are none of them stay in the text (`besideNotes`). A note with no list is
written where it is first cited. *Origin:* new. *Why:* references came in the order of citation
under their printed numbers (44, 56, 28), and uncited ones were lost. *How it could go wrong:* a
long bibliography that the text hardly cites is now in the book in full.

**W-1802 A note's number is printed once.** *(New in WP-GF; html-to-epub, `dropPrintedLabel` in
`packages/html-to-epub/src/sanitize.ts`.)* The number a note opens with goes when it is the number
its link back shows. Only a label that opens the note, in an element of its own or set off by a
bracket, full stop or colon. *Origin:* new. *Why:* "44 [44] D. Author …". *How it could go wrong:*
a note whose own words open with its number and a full stop loses that number.

**W-1803 A section named like furniture.** *(New in WP-GF; html-to-epub, `textSection` in
`packages/html-to-epub/src/preclean.ts`.)* A box with a class such as "related" or "toc" stays when
it opens with a heading that is no pitch, and its name is made of that heading's words, or it says
only that the contents list it, or only that it is not printed and it holds prose. Its class and id
are set aside while Readability runs, for it reads them the same way. *Origin:* new. *Why:* a
paper's "Related Work" was removed as related articles, and every short section of another's as a
contents list. *How it could go wrong:* a site's own box whose class repeats its heading; a list of
site headings in the common languages keeps those out.

**W-1804 A table in a pop-up.** *(New in WP-GF; html-to-epub, `popupTables` in
`packages/html-to-epub/src/preclean.ts`.)* A table of data in a pop-up that the text opens, with no
form or pitch in it, goes where the page opens it. *Origin:* new. *Why:* the text held only a
thumbnail and every pop-up is removed. *How it could go wrong:* a table that the text also shows as
a picture is there in both forms.

**W-1805 A figure set in a button.** *(New in WP-GF; html-to-epub, `holdsFigure` in
`packages/html-to-epub/src/preclean.ts`.)* A button that holds a figure with a caption of its own is
unwrapped. A button's bare picture still goes. *Origin:* new. *Why:* figures that open larger at a
click were removed with their buttons. *How it could go wrong:* a captioned card set as a button.

**W-1806 Text under a figure's caption.** *(New in WP-GF; html-to-epub, `figureText` in
`packages/html-to-epub/src/sanitize.ts`.)* What the page names as the picture's description, and
the lines beside the caption that are sentences, are written with the caption, or after the figure
when long (FIGURE_TEXT_CHARS). Credits, labels, controls and what the caption says already are not.
*Origin:* new. *Why:* a figure kept its picture and caption only. *How it could go wrong:* a
sentence that belongs to the page's viewer.

**W-1807 A folded box of the text.** *(New in WP-GF; html-to-epub, `foldedBox` and `foldedAnswer`
in `packages/html-to-epub/src/preclean.ts`.)* A box hidden until its button opens it stays when it
is inside the article, opens with a heading or stands right after the heading whose button names
it, holds a paragraph of prose, asks nothing of the reader and is no second copy. *Origin:* new.
*Why:* answers and background boxes were lost. *How it could go wrong:* a folded box that the site
wrote for every page and words as prose.

**W-1808 Blocks left out between kept neighbours.** *(New in WP-GF; html-to-epub, `restoreRows` in
`packages/html-to-epub/src/index.ts`.)* When Readability takes one box or paragraph inside the text
and joins only paragraphs to it, the headings, lists, tables and lead-in lines of the same row go
back to their places, if ROW_KEPT or more blocks of the row were kept. Boxes of links and pitches do
not. *Origin:* new. *Why:* an introduction and several lists and headings were lost. *How it could
go wrong:* an unmarked line about the site between two paragraphs goes back too.

**W-1809 The first part of an article in two parts.** *(New in WP-GF; html-to-epub,
`restoreOpening` in `packages/html-to-epub/src/index.ts`.)* When only the second part was kept (the
posts of a live page), the prose of the first goes back before it, if the page names its box the
article's body and it has OPENING_PARAGRAPHS or more paragraphs. *Origin:* new. *Why:* the report
above a live page's posts was lost. *How it could go wrong:* a second story in a box of that name.

**W-1810 A formula set as a picture is a word of its sentence.** *(New in WP-GF; html-to-epub,
`formulaPicture` in `packages/html-to-epub/src/sanitize.ts`.)* A picture named for a formula, or
drawn from TeX by a service, is kept however small and does not count towards the limit on the
number of pictures. The limit on bytes stays; where the picture is missing, its alternative text is
printed as text. *Origin:* new. *Why:* one-letter symbols were dropped as icons, and past a hundred
formulas the rest of a page's pictures were dropped. *How it could go wrong:* an icon in a box named
"formula".

**W-1812 A numbered remark is no reader's comment.** *(New in WP-GF; html-to-epub, `remarkBox` in
`packages/html-to-epub/src/preclean.ts`.)* A box named "remark" stays when its class also names a
theorem, or its first word is Remark and its class names no other furniture. *Origin:* new. *Why:*
Readability reads "remark" as comments. *How it could go wrong:* a comment that opens with "Remark".

**W-1813 A heading with nothing under it that is no empty section.** *(New in WP-GF; html-to-epub,
`dropEmptySections` in `packages/html-to-epub/src/index.ts`.)* A heading followed by another stays
when the page ranks the second one lower, when it is one of the speaker's lines of an interview
(SPOKEN_HEADINGS or more headings of its rank, half of them or more, are sentences), or when a video
was all its section held, which then leaves its link. *Origin:* new. *Why:* an interviewer's lines
and the titles of parts vanished. *How it could go wrong:* a run of teaser titles that are all
sentences.

**W-1814 The box of a figure's picture.** *(New in WP-GF; html-to-epub, `figurePictureBox` in
`packages/html-to-epub/src/index.ts`.)* In a figure with a caption, the box of the picture is not
dropped as mostly links because a short link ("Full size image") stands under it. *Origin:* new.
*Why:* with W-1800 a paper's figures stay in the text, where Readability emptied them. *How it could
go wrong:* a captioned card whose picture is not itself a link.

**W-1815 A box that the page names a figure.** *(New in WP-GF; html-to-epub, `figureOf` in
`packages/html-to-epub/src/preclean.ts`.)* A box of class "figure" with one picture, a caption and
paragraphs of description becomes a figure (picture and caption) and the paragraphs after it. Its
links to download the picture go. *Origin:* new. *Why:* the paragraphs made it no figure, and the
picture and caption were lost. *How it could go wrong:* a box of text that is only named a figure.

**W-1323 An appeal drawn as a picture goes.** *(New in WP-DP; html-to-epub, `sponsorPictures`.)*
A picture whose alt text is an appeal ("Support us", "Donate", "Subscribe", "Become a member")
goes with every uncaptioned copy of the same picture on the page; and a picture with no alt text
or caption goes when the box holding only it stands beside a paragraph (a `p`, not a sign-up box
with its own heading and button, which a chart may stand beside) of 300 characters or fewer that
links to the site's own sign-up page (W-1311's sign-up paths). *Origin:* new. *Why:* a
donation pitch's art and a newsletter's art beside its sign-up line came out as the article's
pictures. *How it could go wrong:* an article's picture that happens to stand beside a short
sign-up line goes when it has neither alt text nor caption.

**W-1324 A site's logo goes.** *(New in WP-DP; html-to-epub, `sponsorPictures`.)* An uncaptioned
picture with no alt text goes when its file name names it a logo ("logo", "logos" as a word of
the name). *Origin:* new. *Why:* a magazine's logo in a partner box and a site's small logo in
its membership pitch were kept. A link to a site's front page is no sign: charts link to their
maker's site. *How it could go wrong:* an article about a logo whose picture has neither alt
text nor caption loses it.

**W-1325 A section's badge becomes its name.** *(New in WP-DP; html-to-epub, `sponsorPictures`.)*
An uncaptioned picture in a link to a section of the same site (a path of one to three short
words, no digits, ending in a slash, not the page itself, not a picture's own page) goes when the
link also holds a label of 3 words or fewer and the alt text is 3 words or fewer (the alt text
then stays in its place: "From the show Sports"), or when the link holds only the picture, with
no alt text and no other link with words to the same page beside it (a caption). *Origin:* new.
*Why:* a news site's show badge and a blog's banner to its directory, reused across the site,
came out as pictures. *How it could go wrong:* an uncaptioned picture with no alt text linked to
a site's category page goes; an illustration linked to its entry, with alt text or a caption
link, stays.

**W-1816 A formula as a line that keeps its grouping.** *(New in WP-GF; html-to-epub, `texLine`
and `mathLine` in `packages/html-to-epub/src/math.ts`.)* A formula given as MathML or TeX (its
text alternative, its annotation, a picture's alt from a service that draws TeX) is read into a
small tree and written as text. Scripts are `<sup>` and `<sub>`; what is set smaller again inside
one is written on its line ("a^(n+1)"). Brackets are added where height carried the meaning: a
fraction's terms ("(a + b)/c", "a/(bc)"), the whole fraction beside a factor or under a script, a
root over more than one sign ("√(x + 1)"). A formula with no safe line is refused: tables
without brackets, a formula set at a brace or over a letter, commands not known. *(Changed in
WP-GI: matrices, cases, labelled arrows and wide accents have a line, W-1822.)* It then shows the page's own picture of it, else
its TeX, else its signs as before. Lines aligned on their relation are lines, with a remark or a
second formula beside one set apart. Bold and slanted mathematical letters, which few fonts have,
are written as plain ones, bold in `<b>`; a number the TeX gives goes to the end of its line. *Origin:* new. *Why:* the signs were printed in a row, so x² read
"x2" and a fraction's terms ran together, or the raw TeX was printed. *How it could go wrong:* a
name of several letters that the page typed as single letters is read as their product; brackets are
added more often than a reader needs.

**W-1817 Formulas that a script draws.** *(New in WP-GF; html-to-epub, `markFormulas` in
`packages/html-to-epub/src/math.ts`.)* On a page that loads a formula script, or has boxes named for
one, TeX between its marks (`\( \)`, `\[ \]`, `$$ $$`, over line breaks too) is a formula. `$ $`
is one only where the page's settings say so. Code and links are left alone. A formula drawn before
the page was saved is read from its MathML or TeX, once, and the drawn copy goes. *Origin:* new.
*Why:* the raw TeX was printed. *How it could go wrong:* settings kept in another file leave `$ $` as
it stands. Where a page sets one letter in both of TeX's script faces, which Unicode does not tell apart,
the formulas with the rarer face (`\mathscr`) show their TeX (`markScripts`). A small picture
whose alt is one TeX command (`\oiint`) is a sign of its formula, not an icon, and is printed as
that sign. Words with no command between two displays are words (`PROSE`).

**W-1818 A display formula and its sentence.** *(New in WP-GF; html-to-epub, `onlyFormula` and
`markContinuations` in `packages/html-to-epub/src/sanitize.ts`.)* A line that holds a formula and at
most its number is set as a display (`p.formula`), and so is each row of a table that is named for
equations and has no head. The paragraph after it that opens with a small letter goes on with the sentence and is
not indented (`p.goes-on`). *Origin:* new. *Why:* "where x is …" looked like a new paragraph.
*How it could go wrong:* scripts without small letters show no such sign and stay as they were.

**W-1819 Descriptions with no term are an indented block.** *(New in WP-GF; html-to-epub, `dl` in
`packages/html-to-epub/src/sanitize.ts`.)* A list of only `dd` is how a wiki indents lines: it
becomes `div.indented`, or plain displays when it holds formulas only. *Origin:* new. *Why:* its
lines became ordinary paragraphs. *How it could go wrong:* deep nesting narrows the lines.

**W-1820 Long words of a web page break at the margin.** *(New in WP-GF; html-to-epub,
`STYLESHEET` in `packages/html-to-epub/src/index.ts`.)* `overflow-wrap: anywhere` on the body, as in
books from PDFs. *Origin:* new. *Why:* long addresses and formulas ran off narrow screens. *How it
could go wrong:* a reader that ignores the property shows no change.

**W-1821 A section of figures or files in the contents.** *(New in WP-GI; html-to-epub,
`listedSection` in `packages/html-to-epub/src/preclean.ts`.)* A box named as an entry of the page's
contents (`toc-section` and the like) is content when it opens with its heading and holds a data
table or a figure of its own, whatever its links, or when it has prose, a list or a table and
under three letters in ten stand in links. Printed addresses (a DOI, a URL) are not counted as
links. A picture that links to another page is a card, not a figure. A kept section with many
links loses its boxes, so that its blocks stand beside the text's own and the extraction does not
take it for a menu. *Origin:* new. *Why:* an appendix with only a figure, and the list of a
paper's supporting files with the DOI of each, were left out. *How it could go wrong:* a contents
list whose box is named as one of its own entries and has a table in it is printed.

**W-1822 Matrices, cases, labels and wide accents on the line.** *(New in WP-GI; html-to-epub,
`gridLine`, `casesLine`, `stacked`, `braced` and `accent` in `packages/html-to-epub/src/math.ts`.)*
A matrix is written inside its own brackets, cells apart by commas and rows by semicolons
("[1, 0; 0, 1]"); one with a comma in a cell, an empty cell or no brackets is refused. Cases are
written "{0 if x < 1; 1 if x ≥ 1}", where each line has a condition or is itself a relation; a comma
stands before a condition without a joining word. A label on an arrow or a relation is its index
("→" with a raised d). A bar over several letters follows their brackets ("(g(x))¯"); a hat or a
tilde does so raised. An arrow over a letter set by `\stackrel` is its accent. Words at a brace
follow the braced part in square brackets. `\R`, `\N`, `\Z`, `\Q` and `\C` are the number sets.
Where the page has a picture of a matrix, cases or a wide accent, the picture stays. *Origin:* new.
*Why:* such formulas were printed as raw TeX. *How it could go wrong:* a large matrix is a long
line, which reads worse than a picture would.

**W-1823 A display formula inside a paragraph.** *(New in WP-GI; html-to-epub, `blockish` and
`flow` in `packages/html-to-epub/src/sanitize.ts`.)* `$$ … $$` and `\[ … \]` in the middle of a
paragraph stand on their own line, as the page draws them. The stop or comma after a display goes
to its line, and the rest of the paragraph is not indented, whatever letter it opens with; W-1818
holds inside notes too. In a table's cell the formula stays in its line, and so does `$$ … $$` on a page
whose settings list it for formulas in the line. *Origin:* new. *Why:* displays were run into the
sentence. *How it could go wrong:* a page with those settings in another file gets short formulas
on lines of their own.

**W-1824 Slanted names stay slanted.** *(New in WP-GI; html-to-epub, `plainLetters` in
`packages/html-to-epub/src/math.ts`.)* Two or more slanted mathematical letters in a row, or a name
that the page marks as italic (`\mathit`, `mathvariant="italic"`), are set in `<i>`. A single letter
stays plain. *Origin:* new. *Why:* names of variables ran into the words beside them. *How it could
go wrong:* two factors that the page typed in slanted letters are set in `<i>` as well.

**W-1870 A closed panel's text.** *(New in WP-GO; html-to-epub, `openPanels`, `shelvePanels` and
`restorePanels` in `packages/html-to-epub/src/kept-parts.ts`.)* A hidden box of the article that a
button, a link or a heading of the page opens (`aria-controls`, `aria-labelledby`, a link or a data
attribute with its id) is printed open, under the words of its opener as a heading. It must hold a
paragraph of 100 letters, no form or frame and few links, and no name or paragraphs of a notice, a
share menu or a pitch. A panel of which three runs of four words in ten are already on the page is a
second copy and stays out. The panel is set aside while the extraction looks for the article and
goes back where it stood; one with no place left is named in the report. *Origin:* new. *Why:*
transcripts behind a button were left out. *How it could go wrong:* a panel whose opener the page
ties to it only in a script still stays out.

**W-1871 A wiki article's fact box.** *(New in WP-GO; html-to-epub, `factBoxes` in
`packages/html-to-epub/src/kept-parts.ts`.)* A box with a class that names an infobox and two or
more rows of a name and a value stays where the page has it, as a plain table of two columns. Its
title is the caption, and is left out when it is the article's. A line across the box stays one, a
row of more cells becomes one (its values parted by W-2056), and pictures go before the table as figures with the words of their
cell or of the row under them. A picture under 100 pixels wide is a flag or an icon and stays in its
line; one of 50 pixels or more that stands beside a wider picture, one a cell, goes with it.
*(Changed after WP-GU: a coat of arms was left in the table while the flag beside it moved.)* Location maps, coordinates, edit links and the last row of links to
sister sites stay out; a box in which notes are cited, which was printed before, keeps its maps and
coordinates. A gallery alone in a plain box is not dropped with the box. A box most of whose values are links to numbered pages (the years
around one) is navigation and is left to the other rules. *Origin:* new. *Why:* the box was dropped
for its links. *How it could go wrong:* a box with a class of another name is still dropped.

**W-1872 An item's heading said twice.** *(New in WP-GO; html-to-epub, `joinRepeatedHeadings` in
`packages/html-to-epub/src/index.ts`.)* A linked heading followed at once by a plain one of the same
level that says the same words, or the same and more, is one heading: it keeps the number and the
link and takes the longer wording. Where a page pairs two or more items so, a numbered, linked
heading with different words over the plain one stays too. *Origin:* new. *Why:* the first of the
two was dropped as an empty section, and the item lost its number and link. *How it could go wrong:*
where the words differ the item shows two headings, as the page does.

**W-1873 A unit written twice.** *(New in WP-GO; html-to-epub, `keepUnits` in
`packages/html-to-epub/src/kept-parts.ts`.)* A time or an amount with its unit once for the eye and
once for screen readers keeps the unit once. *Origin:* new. *Why:* both copies were dropped, and "15
minutes" was printed as "15". *How it could go wrong:* a unit that the page abbreviates in one copy
is printed in the form that stays.

**W-1874 The next article under this one.** *(New in WP-GO; html-to-epub, `dropOtherArticles` in
`packages/html-to-epub/src/kept-parts.ts`.)* When the first of several like boxes side by side
states the page's own address and holds its title, a later one that states another address, not one
below the page's, and has a title of its own is another article and goes. The report names it.
*Origin:* new. *Why:* pages that load the next article as one scrolls were saved with it, and it was
printed as this article's end. *How it could go wrong:* a page that states no address on its boxes
keeps the other articles.

**W-1920 Lossless WebP.** *(New in WP-GU; html-to-epub, `decodeLossless` in
`packages/html-to-epub/src/images/webp-lossless.ts`.)* A lossless WebP picture, and the first frame
of a lossless animation, is read by a decoder written from the format's specification (RFC 9649).
Lossy ones are read by the package as before. A file that is cut off, breaks a rule of the format or
states more than 40 megapixels is not decoded, and its words stand in its place; the size is checked
before memory is set aside. *Origin:* new. *Why:* the package read about half of real lossless
files wrongly, as coloured noise, and reported them as good. *How it could go wrong:* the format has
no checksum, so a file whose bytes were changed but still make sense is shown with the damage, as a
browser shows it.

**W-1921 Wide pictures between the parts of an article.** *(New in WP-GU; html-to-epub,
`joinSplitBody` and `widePictures` in `packages/html-to-epub/src/preclean.ts`.)* A picture as wide
as the page can close the text's column, and a new column box of the same class opens after it. When
nothing of the text but whole, unlinked figures stands between such boxes (a sidebar's own content
does not count), the figures and the later boxes move to the end of the first, in page order, also
when a later box holds only a picture. The first box holds prose and not the page's title, and
together the boxes hold most of the page's prose. *Origin:* new. *Why:* such figures were lost, and
the pictures of the later boxes changed places. *How it could go wrong:* a stream of short items of
one class, with a figure between them and no headings, is read as one text; its order is the page's.

**W-1922 The page's own picture above the headline.** *(New in WP-GU; html-to-epub,
`headlinePicture` in `packages/html-to-epub/src/index.ts`.)* Pictures outside figures that follow
one another above the headline share one place in the order of blocks. Among them the one that the
page names as its own (its preview picture) wins; with no such picture the first is taken, as before.
*Origin:* new. *Why:* the first was always taken, and a thumbnail from a strip of other stories at the
top of the page opened the article instead of its own picture. Taking the nearest one was tried and
left out: the nearest can be a promotion in a closed panel. *How it could go wrong:* on a page that
names no picture, or one that is not in the page, a thumbnail can still open the article.

**W-1923 A page of hundreds of pictures.** *(New in WP-GU; html-to-epub, `processImages` in
`packages/html-to-epub/src/images/process.ts`.)* Up to 300 pictures are taken from a page instead of
100; what limits a book is the bytes of its pictures (20 MB). A picture the book has no room for is
let go as soon as that is known, in page order, and past the first 100 pictures a book that is as
good as full takes no more and the rest are not fetched. *Origin:* new. *Why:* long pages lost
pictures while there was room for them; without the second part, a page of large pictures would be
fetched and decoded for nothing. *How it could go wrong:* a small picture after the 100th, which
would still have fitted into the last twentieth, is left out.

**W-1924 Page order without a browser.** *(New in WP-GU; html-to-epub, `startsBefore` in
`packages/html-to-epub/src/dom.ts`.)* Rules that ask which of two elements comes first on the page
walk the tree to find out. *Origin:* new. *Why:* the DOM library used outside browsers answers
`compareDocumentPosition` by how deep the two are nested, so the same page could be converted
differently in Node and in a browser. *How it could go wrong:* none known; in Chromium the answers
are the same for every pair tried.

**W-1940 A busy site is given time.** *(New in WP-GW; html-to-epub, `PictureFetcher` in
`packages/html-to-epub/src/images/fetching.ts`.)* When a site answers a
picture with 429 or 503, nothing more is asked of it until it has had time: as long as its
Retry-After says, up to a minute, else 2 seconds, then 4, 8, 16 and 32. After a refusal the site is
asked for one picture at a time, first a second apart, then twice as fast after each good answer
until it is as before. A site that is still refusing after 90 seconds of waiting is not asked again
for this book. *Origin:* new. *Why:* a site that allows 200 requests a minute gave the first 200
pictures of a paper of 298; the old retry, sent at once, was refused as well, and 98 pictures were
lost. *How it could go wrong:* a site that refuses robots with 429 for good costs a minute of
waiting, though pictures on other sites go on meanwhile (W-1941).

**W-1941 One slow site does not hold up the others.** *(New in WP-GW; html-to-epub, `Places` in
`packages/html-to-epub/src/images/fetching.ts`.)* A picture that waits for its site gives its place to the
next picture on another site, and a site that gives no answer keeps one place at most. When finished
pictures behind a waiting one add up to a whole book's worth of bytes, no more are started. Pictures
are put in the book in page order, whenever they came. *Origin:* new. *Why:* a few dead addresses
early in a page took every place. *How it could go wrong:* none known.

**W-1942 Which failures are asked for again.** *(New in WP-GW; html-to-epub, `PictureFetcher.judge` in
`packages/html-to-epub/src/images/fetching.ts`.)* No answer (a dropped connection, a timeout) or a server
error: once more, after 2 seconds; after four such tries in a row each further picture of that site
is tried once only. Any other error (404, 410, 403): not again, since the answer will not change.
Too large: not again, as before. When the caller's fetcher gives null, nothing is known, and it is
asked once more at once, as before. *Origin:* new; the single retry is older. *Why:* the retry was
wasted on pictures that are not there, and came too soon for the rest. *How it could go wrong:* a
site that answers 404 for a moment loses that picture; such answers were not seen.

**W-1943 One time limit for the pictures of a book.** *(New in WP-GW; html-to-epub, `limits.imageTimeMs` in
`packages/html-to-epub/src/index.ts`.)* All the pictures of a book together get 180 seconds, waits
included. Then requests still out are ended, what has come stays, and the rest become links, as
pictures that fail always did. `report.imagesNotFetched` counts the pictures that did not come, by why,
and a warning says it in words. *Origin:* new. *Why:* each picture had its own limit, so 100
pictures on a site that never answers took 17 minutes, and 300 took 50. *How it could go wrong:* on
a very slow line, a page of hundreds of pictures loses its last ones; the count shows it.

**W-1944 Picture pages in page order.** *(New in WP-GW; html-to-epub, `processImages` in
`packages/html-to-epub/src/images/process.ts`.)* The few picture pages asked for a book go to the first
thumbnails on the page, not to those that arrived first. *Origin:* new. *Why:* the same page could
give two different books, depending on which picture was quicker. *How it could go wrong:* none known.

**W-1950 The line under the headline.** *(New in WP-GX; html-to-epub, `standfirsts` and
`restoreLead` in `packages/html-to-epub/src/index.ts`.)* A standfirst, subtitle or abstract set
between the headline and the text comes back as the first paragraph of the book, whatever it is made
of: a plain box, a small heading, a paragraph without a full stop, or a line in a header that the
clean-up drops whole. The page itself has to say that it is one: its description or its second
headline (`alternativeHeadline`) opens with the same 40 letters (a shorter line has to be all of it), or
its box is named a standfirst
(`dek`, `standfirst`, `subtitle`, `chapo`, `abstract` and the like) and the line has six words or
more. Left out: the site's motto, a line of facts (a date between bars, "1,965 words", "7 min read"),
a line that ends in a colon, a pitch, a line of links, the writer's name inside the line, a box whose
name other lines on the page share (cards of other stories), and anything in a sidebar, menu, form,
table or figure. The heading of its box ("Abstract") comes with it. A line that the article already has
is not said twice. *Origin:* new. *Why:* it was the largest loss left: the article extractor takes the
box that holds the running text, and the line above it is in another box. The older rule took only
paragraphs that end like a sentence. *How it could go wrong:* a description written for search
engines that is also printed under the headline is taken for a standfirst.

**W-1951 Sections left out beside kept ones.** *(New in WP-GX; html-to-epub, `restoreSections` in
`packages/html-to-epub/src/index.ts`.)* A manual page is often a row of boxes of one kind, each
opened by its own heading. The article extractor can take one of them, or only a large table inside
one. When half or more of the article comes from such a row, and the row's other sections hold 100
words of prose or more that the book lacks, the whole row stands in for the article, in page order,
with the page's own prose between the sections. It is not done when any line of the article would go
missing. A section of links or a pitch stays out, and so does a
row in a sidebar, footer or form. *Origin:* new. *Why:* one page of a database manual kept one table
of 2,400 words and lost 8,600 words. *How it could go wrong:* a page whose text and extras (other
stories, a biography) are boxes of the same kind under headings gets those extras back.

**W-1953 A caption beside the lead picture.** *(New in WP-GX; html-to-epub, `captionNear` in
`packages/html-to-epub/src/index.ts`.)* The lead picture's caption is also read from the element right
after the figure, or right after the link that holds only the picture, when that element is a
`figcaption` or its class name has the part "caption". *Origin:* new. *Why:* the caption was looked for
inside the figure only, and beside a picture only while no other picture was near. *How it could go
wrong:* none known.

**W-1954 Addresses that a reader app can open.** *(New in WP-GX; html-to-epub, `openableUrl` in
`packages/html-to-epub/src/sanitize.ts`.)* In a link's address, after the host, square brackets, braces,
bars, backslashes, quotes and angle brackets are written as their codes, as a space and a bare "%"
already were. *Origin:* extends the older rule. *Why:* browsers forgive them, but they are not valid
in an EPUB and some reader apps refuse the link. *How it could go wrong:* none known; the coded
address leads to the same page.

**W-1960 The next stories on a page that scrolls on.** *(New in WP-GY; html-to-epub,
`dropOtherStories` in `packages/html-to-epub/src/kept-parts.ts`.)* A news page can load the next
stories under the one that was asked for. Saved after scrolling, it holds several, and the book could
get the longest one under the first one's headline. W-1874 needs the address of each story; this rule
goes by structure. The page has two or more boxes of the same kind (element and first class), each with
its own main heading (`h1`), the writer, day or hour before its first paragraph, and a paragraph of 15
words or more. Exactly one main heading on the page says what the page's own title says (its shared
title, `og:title`; without one, the window's title), whole or without the site's name. That heading
stands in the first box. Then the other boxes go, and the report names each. Nothing changes when no
heading or more than one says the title, when the title stands outside the boxes, when a box carries no
writer or day (an article cut into parts), or when the page calls itself a live blog. *Origin:* new.
*Why:* another story's text under this story's headline is as bad as lost text. *How it could go wrong:*
a digest whose own title is that of its first entry would keep only that entry.

**W-1961 A picture that is a button.** *(New in WP-GY; html-to-epub, `pictureButtons` in
`packages/html-to-epub/src/kept-parts.ts`, and `restoreFigures`.)* The clean-up drops buttons with all
they hold. A picture that is itself the button that opens it larger now stays: one picture in the button,
no SVG, not declared under 100 px, not in a menu or form, and the button is in a figure or says that
it enlarges (label, class or target). A button with words of its own is left out, but for a message that
several picture buttons repeat ("scroll to load"). A picture also shown outside a button is a second
copy. A row of such buttons, each in a cell with at most a caption, becomes a row of figures with those
captions; it goes after the text when it stands there, also below a box of facts. *Origin:* new.
*Why:* picture essays lost 9 of 10 pictures, and papers lost their figures. *How it could go wrong:* a
large control drawn as a photograph.

**W-1962 A plain box of a picture and its caption.** *(New in WP-GY; html-to-epub, `captionedBoxes` in
`packages/html-to-epub/src/kept-parts.ts`.)* A box of just one picture and one line of up to 300
characters under it, with two or more paragraphs of 15 words beside it, is a figure, and the line is
its caption. The line has to open with a label and a number ("Figure 4.") or say what the picture's
description says. As a figure it goes back into the text when the article extractor leaves it out.
*Origin:* new. *Why:* pages made from AsciiDoc mark figures as plain boxes, and one lost all its
pictures. *How it could go wrong:* a teaser whose line repeats its picture's description, set among
the paragraphs without a link.

**W-1963 The picture, not its blurred preview.** *(New in WP-GY; html-to-epub, `fixUrlsAndImages` in
`packages/html-to-epub/src/preclean.ts`.)* The article extractor gives a picture whose class says
"lazy" the address found in the last of its attributes that holds one. When the page also names a
blurred preview or a small copy in an attribute, that one won. The clean-up has already found the
picture's own address, so it takes the word out of the class, and the extractor leaves the address alone.
A picture for which only a placeholder was found keeps the class. *Origin:* new. *Why:* a site's
books had blurred pictures in the text. *How it could go wrong:* a page whose `src` is a small copy not
known as a placeholder, with the real address in an attribute that the clean-up does not know.

**W-1980 The text's own column, whatever it is named.** *(New in WP-GZ; html-to-epub, `holdsPageText`
and `portalText` in `packages/html-to-epub/src/text-boxes.ts`.)* A class or id with "sidebar" in it can
name a layout that has a sidebar, or a column set as narrow as one. Such a box is the article's when it
holds three or more paragraphs of prose (80 characters, under half links) and 60% or more of all such
prose on the page, and its names say nothing of comments, related stories or a newsletter. The clean-up
leaves it, and its names are set aside while the article extractor reads the page. In the same way a
wiki's box named "portal" stays when it holds a sentence or a list item of prose and under 40% links; the
box that links a topic's portal holds an icon and a link. *Origin:* new. *Why:* books that kept
one paragraph of twenty. *How it could go wrong:* a page of short lines whose only prose stands in its
real sidebar.

**W-1981 A quote marked as an aside.** *(New in WP-GZ; html-to-epub, `quoteAside` in
`packages/html-to-epub/src/text-boxes.ts`, used by `keepTextBoxes`.)* Forum software writes a quote as
`<aside><blockquote>`, and the article extractor deletes every aside. An aside that is a quote (70% or
more of its words, no heading, form or frame) with 300 characters of unlinked text round it is
unwrapped and stays a plain quote. The older tests still hold: a quote that repeats the page's own text
(a pull quote) and one that asks something of the reader go. *Origin:* extends W-1312's rule for boxes in
the text. *Why:* a review that quotes its sources lost every quote. *How it could go wrong:* a
testimonial set as a quote in an aside.

**W-1982 A form round the whole page.** *(New in WP-GZ; html-to-epub, `unwrapPageForms` in
`packages/html-to-epub/src/text-boxes.ts`.)* Some servers post each page back to itself and wrap all of it in one
form. Forms are dropped with what they hold, so nothing was left. A form that holds the page's main
part, article or title and half or more of its visible text is unwrapped; its fields and buttons go as
any others. *Origin:* new. *Why:* whole articles gave up. *How it could go wrong:* a page that is one long
questionnaire is read as an article.

**W-1983 A picture's file details.** *(New in WP-GZ; html-to-epub, `largerPictures` in
`packages/html-to-epub/src/text-boxes.ts`.)* A picture that links to its own full file, with the file's name
and its size in pixels printed in the link, reads as a box of nothing but links, and was dropped. It is a
figure now, and the printed details go, after the page's length has been judged. *Origin:* new.
*Why:* forum posts lost their screenshots. *How it could go wrong:* a caption inside the link that also
gives a size in pixels.

**W-1985 The name in a byline.** *(New in WP-GZ; html-to-epub, `bareByline` in
`packages/html-to-epub/src/bylines.ts`.)* A byline is often read whole from its box. A label before the
name ("By:", "Author:", any short line without digits that ends in a colon) goes, and so do a date
or hour before or after it, and what stands on later lines from the first with a digit, a colon or a
separator (a role, a department, a date). When only labels and dates are left there is no author. Digits
in a name written as one word stay (forum names). It works on each author found, not on the choice between
the page's own list of authors and its visible byline: cleaned earlier, a byline cut to its first name won
over a paper's full list. *Origin:* extends the older removal of "By". *Why:*
title pages and libraries showed "By By: ..." and dates as authors. *How it could go wrong:* "di", "af" and the like go only when
written small; for "Von", "Por" and "By" as a name see W-2003.

**W-2000 Cards of other stories.** *(New in WP-HB; html-to-epub, `markOtherStories` in
`packages/html-to-epub/src/other-stories.ts`.)* Before the article extractor runs, the box of the text is
found: the smallest that holds 70% of the page's prose, or 1.5 times the next one's, then widened to
what its paragraphs, headings and lists stand in. A run of cards is a box of two or more parts, each about one
other page of the same site with a title for its link and 60 words or fewer, and no more than 8 words besides. After
the text's box it is marked when every part has a picture or a linked heading, or the box is named as related
stories. Inside the text's box it is marked only when 85% of it is links that hold pictures or
blocks, or it is so named, or it is a box below the prose with a linked heading in every part; and there it goes only
if nothing of the article follows it. The marked parts leave the article once it is known that there
is one, when 100 words stay, and are listed in `report.removed`. Chapters of the page itself, files, and pages of a
wiki never count. *Origin:* new. *Why:* books ended in dozens of headlines and job offers. *How it could go
wrong:* a round-up whose items are only linked headings, set in a box below its introduction.

**W-2001 Sign-up boxes.** *(New in WP-HB; html-to-epub, `markSignUps` in the same file.)* The largest box round an
e-mail field with 70 words or fewer, and no title, table, code, quote or note in it, is a pitch wherever it
stands. *Origin:* new. *Why:* the older rules read class names and set phrases; these had neither. *How it
could go wrong:* a short text that explains the field it stands beside.

**W-2002 A picture twice in its figure.** *(New in WP-HB; html-to-epub, `oncePerFigure` in
`packages/html-to-epub/src/sanitize.ts`.)* A figure whose pictures are all the same file (a small copy
and the one a press enlarges, a copy in its caption) shows it once, with the longest description.
*Origin:* new. *How it could go wrong:* a figure that repeats a picture on purpose.

**W-2003 "Von", "Por" and "By" as names.** *(New in WP-HB; html-to-epub, `withoutBy` in
`packages/html-to-epub/src/bylines.ts`.)* Refines W-1985. A name from the page's data (JSON-LD, meta tags)
keeps such a word, unless a colon follows it or the page is in its language and a whole name follows
("Von Ada Lovelace" on a German page; "By" with a whole name in any language). A printed byline loses it as
before, but only the first: "By Von Miller" is Von Miller. *Origin:* new. *How it could go wrong:* a German page
whose data gives "Von" as a first name with two more names.

**W-2004 Controls that close the page.** *(New in WP-HB, narrowed in WP-HG by W-2055; html-to-epub, `dropOtherParts` in
`packages/html-to-epub/src/other-stories.ts`.)* A last line of the article that only names a control goes ("Loading",
"Show more", "62 likes"), and so do the marked cards that close it (W-2000). Pages of a wiki are left alone:
their closing lists are matter. *Origin:* new. *How it could go wrong:* a poem that ends in the word "Top".

**W-2030 Units and signs beside numbers.** *(New in WP-HG; html-to-epub, `keepUnits` in
`packages/html-to-epub/src/kept-parts.ts`, `removeBoilerplate` in `packages/html-to-epub/src/preclean.ts`, `insideWords` in
`packages/html-to-epub/src/index.ts`.)* A short line that holds a unit kept by W-1873 ("15 min") is not taken for a
card's reading time. And near the top of the article, where elements without a letter or digit go as
separators, one that stands between two words or numbers in one line stays ("89<span>–</span>90"; a soft
hyphen in an element). *Origin:* corrects W-1873 and W-1871: the first wrote the line the older rule
removes, the second brought fact boxes to the top. *Why:* recipes lost their times, and years ran together
("8990"). *How it could go wrong:* a separator between two loose words of a byline stays.

**W-2031 A short sentence opens a section.** *(New in WP-HG; html-to-epub, `leadsIn` in
`packages/html-to-epub/src/preclean.ts`.)* A heading whose id is its own words ("community" over
"Community") is shielded from Readability, which removes elements by such names, when a sentence of 8 words or more follows it,
less than 30% of it links; before, only longer prose counted. Names that sites give their own boxes stay out.
*Origin:* extends the shield of headings. *Why:* once a page was read in the first pass, a section lost its
heading and its text ran on under the one before. *How it could go wrong:* a site's box with such a heading
and a sentence of its own keeps its heading.

**W-2032 Nothing said twice by a list put back.** *(New in WP-HG; html-to-epub, `restoreRows` in
`packages/html-to-epub/src/index.ts`, `dropSubNotes` in `packages/html-to-epub/src/footnotes.ts`.)* When W-1808 puts back a list or a table
whose paragraphs Readability had kept loose, the loose copies go. And sub-notes set as a list inside their
note ("2.1", "2.2" under 2) are written after it as notes of their own, not in its entry too; they share its
list's number, so the notes read 2, 2.1, 2.2, 3. *Origin:* corrects W-1808 and W-1801. *Why:* a page said five
paragraphs twice, and a wiki article all its sub-notes. *How it could go wrong:* a paragraph that the author
repeats word for word beside such a list is said once.

**W-2033 A formula in a caption.** *(New in WP-HG; html-to-epub, `figure` in
`packages/html-to-epub/src/sanitize.ts`.)* A formula set as a small picture in a figure's caption stays in the caption's sentence and is not
counted among the figure's pictures. *Origin:* corrects WP-GF, which kept such formulas in place but left
them in the figure too. *Why:* papers showed each of them twice, once as a figure. *How it could go wrong:* none known.

**W-2034 A description set as a line is the caption.** *(New in WP-HG; html-to-epub, `captionLines` in
`packages/html-to-epub/src/sanitize.ts`.)* The line right under a figure of one picture without a caption becomes its caption when
it is the picture's own description (`alt`) word for word, two words or more, or that and at most 60
characters (a credit). *Origin:* new. *Why:* W-1963 keeps the page's own picture in place, where before a
copy had carried the caption; the line then read as a sentence of the story. Many pages set captions
so. *How it could go wrong:* a paragraph that is only the description again.

**W-2055 Links among the paragraphs are the author's.** *(New in WP-HG; html-to-epub, `dropOtherParts` in
`packages/html-to-epub/src/other-stories.ts`.)* Takes back a part of W-2004: links to other pages of the site that close the
article as plain paragraphs, or as a list between its paragraphs, stay with their label, also when the
label calls them related. A list with its label in a box of its own goes as before (W-2000). *Origin:* corrects
W-2004. *Why:* authors end their texts with such lists ("More trips to the fun room:"), and nothing in the page
tells them from a site's own when they stand in the text's box; lost text is worse than a few links
too many. *How it could go wrong:* a site that writes its teasers as plain paragraphs keeps them.

**W-2056 Values of one row stay apart.** *(New in WP-HG; html-to-epub, `standApart` in
`packages/html-to-epub/src/kept-parts.ts`.)* Where a row of a fact box (W-1871) becomes one line, " · " stands between two
neighbouring cells that both hold a letter or a digit: "2019 · 2021 · 2022". Not after a colon, not beside a cell
that is only a sign ("3 – 1"), and not at a cell with lines of its own. *Origin:* corrects W-1871. *Why:* the cells ran
together, and names of several words could not be told apart. *How it could go wrong:* a phrase that a page
spreads over several cells gets a mark inside it.

**W-2045 A box whose label is hidden is not hidden.** *(New in WP-HL; html-to-epub, `JUNK` and
`shieldPictureBox` in `packages/html-to-epub/src/preclean.ts`.)* "label-hidden" and
"label-visually_hidden" name a box that shows its content without a label, so they are no longer read as "hidden".
The article extractor reads such words too, and "media". So a box without words, with one picture, beside
a paragraph of prose, loses its class names for the extractor when these are its only words of furniture. *Origin:*
new. *Why:* the screenshots of an article were left out for the name of their box. *How it could go wrong:* a
picture that is no part of the text, alone in a box so named between its paragraphs.

**W-2046 A caption that the text also says, or that is a link.** *(New in WP-HL; html-to-epub, `restoreFigures` in
`packages/html-to-epub/src/index.ts`.)* A figure that the extractor left out goes back unless its caption stands in
the text already. A caption of fewer than eight words without a closing full stop (a speaker's name)
counts as standing there only as a line of its own, not inside a sentence. A caption that is mostly a link
no longer marks the figure as a card when the one link goes round picture and caption, to the
picture's own file or page. *Origin:* new. *How it could go wrong:* a teaser with a short title whose link
opens a picture.

**W-2047 A picture alone between two paragraphs.** *(New in WP-HL; html-to-epub, `picturesAlone` and
`restorePictures` in the same file.)* A picture outside a figure, with no words in its boxes up to the box that holds the
paragraph before it and the one after it, goes back between them when the extractor kept both and left it out. It
stands before a heading that follows it in the page. Marks, sidebars, and pictures in a link to anything but their
own file or page don't count. *Origin:* new. *Why:* plots set in a wide box between two text boxes were lost.
*How it could go wrong:* an advertisement without a link, a label or a name.

**W-2048 Captions hidden from screen readers or set in the figure's footer.** *(New in WP-HL; html-to-epub,
`figureCaptions` in `packages/html-to-epub/src/preclean.ts`.)* A figure's only caption stays when it is marked
`aria-hidden`: the picture's description says the same to a screen reader, and the eye reads the caption. With a
second caption that isn't hidden, the hidden one is a copy and goes as before. Words in the figure's own `<footer>` are its
caption, or follow the caption it has (the credit), unless they are mostly links, a list or a quotation's source. They are set as
run-on text, because paragraphs there would weigh in the search for the text's box. *Origin:* new. *How it could go
wrong:* a footer that holds a control's words.

**W-2049 One lead in two sizes.** *(New in WP-HL; html-to-epub, `pathKey` in `packages/html-to-epub/src/index.ts`.)* The lead
picture is not put above the text when the text has the same file at another size, told by a size at the end of the
file's name ("ship-1152x648.jpg", "ship-640x427.jpg"). *Origin:* new. *How it could go wrong:* two different pictures whose names
differ only in such a size.

**W-2070 The lead is the page's large copy.** *(New in WP-HL2; html-to-epub, `leadImageInfo` in
`packages/html-to-epub/src/index.ts`.)* When the page has the sharing picture several times, the lead is the first copy,
unless the size at the end of its file's name ("ship-150x84.jpg") is under `LEAD_WIDTH` and another copy's is not.
*Origin:* new. *Why:* a gallery's thumbnail came first in the page; it is too small to be shown, so the article opened
without its picture. *How it could go wrong:* a file whose name ends in a size that is not its own.

**W-2071 The caption beside the first picture.** *(New in WP-HL2; html-to-epub, `captionAfter` and `restoreLead` in the
same file, `saysDescription` in `packages/html-to-epub/src/sanitize.ts`.)* The line right after the lead's box is its
caption also when no class says so, if it is the picture's description word for word, or that and a short credit
(the test of W-2034); a heading or a line with a link is not. A bare picture above the headline that goes back into the text takes the
caption set right after it, looked up in the page before the article extractor changes it. *Origin:* new.
*How it could go wrong:* a standfirst that repeats the picture's description.

**W-2072 A slideshow of one picture.** *(New in WP-HL2; html-to-epub, `oncePerSlideshow` in
`packages/html-to-epub/src/sanitize.ts`.)* Two figures in a row with the same single picture and the same caption (its cover and its
only slide) are shown once. Between them may stand one line of at most four words with a number ("View 1 Images"),
which goes too. *Origin:* new. *How it could go wrong:* an author who shows one picture twice in a row with one caption.

**W-2073 The label of a list of links is no caption.** *(New in WP-HL2; html-to-epub, `labelsLinks` in
`packages/html-to-epub/src/index.ts`.)* An element whose class names a caption is not the lead's caption when it stands in a
`<nav>` or right before one: "caption" is there the name of a small type. *Origin:* new. *How it could go wrong:* a
real caption right before the page's navigation.

**W-2074 The button to report an advertisement.** *(New in WP-HL2; html-to-epub, `convertPage` in the same file.)* A
paragraph that is only "Video Ad Feedback" is left out. This is done last, because the line stands between a video's picture
and its headline; without it, the length of the video was read as the picture's caption. *Origin:* new. *How it could go
wrong:* an article about that very button.

**W-1711 Legacy TeX CM operators.** *(New in WP-FO, S2.)*
In `TeX_CM_Maths_Symbols`, read the encoded `¼ ð Þ` as `= ( )`. In
`TeX_CM_Maths_Italic`, read `:` and `;` as the decimal point and comma.
A null in the symbol font can stand for a minus before a superscript digit.
Require a larger base immediately to the left, a digit on the same raised
baseline at the same size, and the minus advance of 7/9 em within 0.03 em.
Use that advance for the sign even if the text layer inserted a blank.

*(Changed in WP-FV.)* Read thorn in this symbol face as plus. A zero-width
negation slash over an equals sign at the same origin and scale forms ≠.
A single spacer from an adjacent script may intervene. Restore unmapped
slots 1 and 20 as a centred dot and ≤ only with their expected advances.
Three centred dots in a run form a mathematical ellipsis. In the simple
Type 1 PI_chars_2 encoding, read the alpha and beta slots when the fallback
letter, original code and advance agree. Explicit glyph names take priority.
EuclidMathOne capitals use the mathematical script alphabet.

**W-1712 Vertical extenders.** *(New in WP-FO, S2 and W-1345.)*
A CMEX10 bar piece can have the height of the font’s tallest bracket. For
adjacent identical pieces at the same x and size with boxes over three em
high and baselines 0.6 em apart, use the measured stacking pitch as each
piece’s height starting at its baseline. W-1345 then joins the sign once.

**W-1713 Powers on bracketed fractions.** *(New in WP-FO, S3.)*
For W-1342, a single non-hanging math symbol with a box over 1.5 em tall
may still be a numerator. Test its foot at 0.2 em below the baseline.
A small raised letter or number drawn immediately after a hanging closing
delimiter and touching its top-right area belongs to that row when a stacked
fraction ends within 0.3 em of the delimiter. This takes precedence over
greater vertical overlap with the preceding line.

**W-1340 A TeX symbol font's low codes.** *(New in WP-DR; S2 `cleanRuns`.)* A run in a TeX
symbol font (CMSY, CMBSY) whose text holds control characters (U+0000–U+001F) is read through
the font's own table for those codes (OMS: "−", "·", "×", "∗", … "≪", "≫", "≺", "≻") before
control characters are stripped. *Origin:* new. *Why:* pdf.js gives such a font's glyphs their
codes when the font has no Unicode map; "≫" (code 0x1D) was taken for a control character and
dropped ("∂λ̃ 1 around γ = 1"). *How it could go wrong:* a symbol font named like TeX's whose
low codes draw other glyphs reads them as TeX's; W-1300 already maps its higher codes the same way.

**W-1540 Large TeX delimiters in a sentence.** *(New in WP-EH, S2, S3 and S11.)*
For a hanging CMEX10 glyph whose text repeats its original code, read decimal
0–7 as “()[]⌊⌋⌈⌉”, 16–25 as “()()[]⌊⌋⌈⌉” and 104–105 as “[]”. A PDF may
supply a Unicode map yet leave these codes unchanged. Save them before
W-07 removes control characters. Keep the measured rows intact for display
selection. In S11 place each bracket outside its contents using the original
drawing order, replacing a misplaced h or i only when the pair is complete.
Require agreement across the page's observations in this font and leave slots with a
custom encoding alone. *Why:* “1/(x−1)” read “1/x−1” and the two sides of a large bracket read as “h” and “i”.
*How it could go wrong:* an unrelated encoding could reuse the name. Require
W-11's hanging geometry and keep ordinary letters and other fonts unchanged.
Require a balanced set on one row of prose. If the contents begin with a
script or have unpaired inner brackets, a piece of the formula may have
moved to another row. Leave the group unchanged. TeX's large brackets are 1.2, 1.8
or 2.4 em high around a maths axis a quarter em above the baseline. Only a row
with two words together outside the formula at the corresponding baseline,
contiguous across gaps smaller than a column gutter, qualifies. A display
beside prose in another column keeps its original measurements.

**W-1341 A script of another row is no limit.** *(New in WP-DR; S3 `stackedLimit`.)* A small run
over or under a big operator is not taken as its limit when it touches the end of a run at least
a script's ratio larger in another row (within `SCRIPT_TOUCH_EM` of its end, overlapping it
vertically): it is that run's script. *Origin:* new. *Why:* "f̂_λ^(RF) only depends on … 1/P ∑ⱼ₌₁ᴾ"
set the λ under "f̂" just over the ∑ of the next line, which read "∑ⱼ₌₁^λP". *How it could go
wrong:* a limit set right after a larger letter of the line above stays out of the operator.

**W-1342 A fraction's line, its height and its terms.** *(New in WP-DR; S3 `stackedFractions`,
changes W-1303.)* Four changes. (1) A hanging sign (W-11: a sum, an integral, a big bracket) beside
the bar is taken as the host only when nothing else stands there, like a run of brackets; with
such a host the fraction's baseline comes from its bar (the bar sits on the maths axis, `AXIS_EM`
over the baseline), not from the sign's high glyph baseline. (2) A bar more than
`RAISED_FRACTION_EM` × the host's size over or under the host's axis is a fraction set in a
script ("K^{1/2}"): it keeps its terms' size and its height, so W-12 makes it a superscript. (3)
The terms' size is that of their letters, not of brackets set larger round a small term. (4) A term
is written with its own scripts as scripts (W-1346) and bracketed unless it is one symbol (a
number, or a word with its primes and scripts after it, "dᵢ", "c₁′") or already one bracketed
group, scripts after it allowed ("(B₍ᵢ₎(z))⁻¹"); a small run that is a script of a letter outside
the terms (touching its end) is not taken into a term. *Origin:* new. *Why:* "1/P ∑ …" beside a
hanging ∑ took the ∑'s baseline and joined the line above as a subscript; "K^{1/2}" read "K 1/2";
"(B₍ᵢ₎(z))⁻¹/P" was dropped (the 10 pt brackets set the term size, and no host was large enough);
"ẽ₂/(P²dᵢ⁴)" read "ẽ2/(P 2d4i)". *How it could go wrong:* a fraction set a little off its axis in a
font with an unusual axis is read as a script; a product of one letter and its scripts before a
second letter ("dᵢgᵢ") is bracketed, which is never wrong but is more brackets than print.

**W-1343 A fraction inside a script.** *(New in WP-DR; S3 `scriptFractions`, changes W-1301.)* In
a run of scripts, the stretch a level rule spans with runs just over it and runs just under it
(and nothing else across it) is a fraction. When those terms are raised and lowered round the
line's baseline it is a fraction on the line, as W-1301 had it; when they are all on one side (a
fraction in an exponent, "e^{−(i−1)/2}") it stays a script of that side, its terms written as
W-1342 writes them. *Origin:* new. *Why:* "e^{−(i−1)/2}" read "e^{−(i−21)}" (the 2 under the bar
read into the term); "d_i = e^{−((i−1))/2}" doubled the brackets. *How it could go wrong:* a rule
drawn under a group of scripts that is no fraction bar (an underline in an index) reads as one
when runs sit just over and under it.

**W-1344 A radical on its radicand.** *(New in WP-DR; S3 `radicals`.)* A "√" from a symbol font
whose box lies over its radicand, with a level rule starting within `ROOT_BAR_EM` of its end,
between its top and just under its baseline, is a radical: it is moved onto the baseline of the
largest letters under the rule (hanging signs and brackets aside), so it joins the radicand's
line in place; when the radicand's letters are more than one symbol and no run under the rule
carries on past its end, it is written "√(…)". The rule is then no fraction bar. A big radical
from an extension font already hangs on its row (W-11) and is left alone. *Origin:* new. *Why:*
TeX's text-size √ is drawn above its radicand, so the "√" made a line of its own or a superscript
before the next run: "O(^√1/N)", "O( N log N)" under a lone "√", "(1− γ)/γ√". *How it could go
wrong:* a rule that starts at a "√" but belongs to something else (an overline after a root)
pulls the "√" onto that line's baseline, which is where it stands anyway.

*(Changed in WP-DS, W-1380.)* A big radical that already hangs is bracketed too, and a stacked
fraction under the rule makes the radicand more than one symbol.

**W-1345 A tall bar drawn in pieces is one sign.** *(New in WP-DR; S3 `stackedBars`, W-11.)*
Pieces of a vertical bar ("|", "∣", "‖", "∥") stacked at the same x, each starting under the end of
the one over it (within `PIECE_GAP_EM`), become one run as tall as them all, on the top piece's
baseline; a piece under a run that ends in the same bar (")∣") goes into that run. "∣" and "∥"
now hang (W-11's signs) like "|" and "‖". The bar then hangs on the row it is drawn across.
*Origin:* new. *Why:* TeX draws \big| and taller bars as a glyph and pieces under it; each piece
made a line of its own, so "|Tr(B⁻¹) − Tr(B₍ᵢ₎⁻¹)| ≤ 1/d" came out as "∣" over "∣" over the sentence
with its bars missing, and the sentence was cut at the gap they left. *How it could go wrong:*
two separate bars set one right under the other at the same x (a column of "|" in a table drawn
as text) become one tall bar; its text is kept either way.
*(Changed in WP-DR, later the same round.)* `PIECE_GAP_EM` went from 0.3 to 0.15: the norm
bars opening two rows of a display, one under the other ("‖Du‖ … ≤ C ‖u − η‖ …" in a cases
brace), lie about 0.26 em apart and were made one bar, which pulled the rows' text out of the
display; TeX's own pieces lie within 0.07 em.

**W-1346 A script's own script.** *(New in WP-DR; S3 `nestScripts`, `termText`, `scriptText`.)* A
run that starts within `NEST_GAP_EM` of a script's end and is set off that script's baseline is
that script's script when it is smaller than it (by the script ratio) or, at its size (TeX's
smallest), set off it towards the main baseline and not past it (a subscript's superscript); of
scripts stacked before it, the one whose end it starts nearest is its base. It is written into the
base in Unicode's raised or lowered characters ("‖y‖_{K⁻¹}"), or in "^(…)" / "_(…)" when one of
its characters has none. Inside a fraction's term the same goes for the term's own scripts
("P²", "dᵢ⁴", "B₍ᵢ₎⁻¹"), a subscript and superscript stacked on one letter reading subscript first.
Right-to-left lines are left alone. *Origin:* new. *Why:* "‖y‖_{K⁻¹}" read "‖y‖_K−1" (the −1 on the
line); "ẽ₂/(P²dᵢ⁴)" read "ẽ2/(P 2d4i)" and "c₂‖y‖²_{K⁻¹}/P" read "(c2‖y‖K2 −1)/P". *How it could go
wrong:* a run of scripts that are siblings (two limits side by side at different heights) can
read as nested; the text is the same characters either way.

*(Changed in WP-DS, W-1381.)* The plain "_(…)" / "^(…)" form is now written only where no markup
can be (alt text); in the book's text such a script is a span.

*(Changed in WP-DY, W-1459.)* **Rows stacked in a term read row by row.** When a fraction's term
(or a radicand) holds runs of the term's own size in two or more rows, their baselines at least
`STACK_ROW_EM` apart and each row overlapping the next across at least half the narrower one (a
binomial's "n−c" over "k", stacked with no bar between), the term is read top row first, the rows
apart by a space: brackets before the rows, then each row as a term (its scripts, and any run
between the brackets, go to the row nearest by baseline), then the brackets after them. No run is
left out. Bracket groups side by side in such a term (two binomials as a product, their middle
brackets often one ")(" run) are first cut apart where a closing bracket meets an opening one with
nothing reaching over the cut, and read group by group. *Origin:* new. *Why:* the term was read by x alone, so the lower row fell into the upper
one: "1 − C(n−c, k)/C(n, k)" set with stacked binomials in a line read "(n−kc)/(nk)", the k inside
"n−c" and the text check missing the "k"s; it now reads "(n−c k)/(n k)", and a hypergeometric mass "C(n/2, k)·C(n/2, o−k)/C(n, o)" that
read "((nk/2)(on−/k2))/(no)" reads "((n/2 k)(n/2 o−k))/(n o)". *How it could go wrong:*
two own-size pieces of one row set an em apart in height and over one another (a hand-made
stack, not a binomial) are read as rows; their characters are the same, only the order changes.

**W-1347 A line of text touches a display by its ink.** *(New in WP-DR; S16 `equations`,
changes W-92.)* In W-92's test of whether a line of text touches a display (which keeps the
display as text), the line's hanging signs (a tall bar made one by W-1345) are measured by their
own boxes, not 0.76 em over their baseline, which for a sign hanging from its top lies above its
ink. *Origin:* new. *Why:* the bars of "|Tr(B⁻¹) − …| ≤ 1/d" made one, the line under a display
"E[gᵢ(z)] = 1/P E[…]" reached into it, and the display was left as loose text. *How it could go
wrong:* none known: the sign's box is where its ink is.

**W-1348 TeX's largest bracket hangs on its row.** *(New in WP-DR; S3 W-11's
`HANG_AXIS_MAX_EM`.)* The row's axis may now lie up to 1.6 em under a hanging sign's top (was
1.4): TeX's \Bigg brackets are 3 em tall, centred on the axis. *Origin:* new. *Why:* "E[(Tr[…])²]"
set with \Bigg brackets left "[" and "]²" on a line of their own over the display. *How it could
go wrong:* a sign with no row of its own reaches a row further down; the nearest row under its top
is still taken first.

**W-1349 A display's group reaches across its fraction bars.** *(New in WP-DR; S16 `equations`,
changes W-92.)* While display rows are grouped into one picture, the group's box takes in each
level rule drawn within `BAR_REACH_EM` of it (above or below) and lying at least half within its
width, as the picture's own box already did: the row on the bar's other side is then measured
from the bar. *Origin:* new. *Why:* a display "Tr(B⁻¹) − Tr(B₍ᵢ₎⁻¹) = −(dᵢ/P Tr(…))/(1 + dᵢgᵢ(z))
= −dᵢgᵢ′/(1 + dᵢgᵢ)" with a long numerator sat 0.4 em over its bar, and the denominator 0.3 em
under it: the two were more than the join gap apart and the display came out in four pictures,
the fraction cut through. *How it could go wrong:* a rule under a display that belongs to the
text under it (a table's top rule) pulls the display's group down by its gap; the rule must lie
at least half inside the display's width.

**W-1350 A run of big brackets hangs whatever its length.** *(New in WP-DR; S3 W-11's `hangs`.)*
A run made only of brackets and bars that passes the hanging test (its box under its baseline)
hangs however many characters it has: TeX closes nested big brackets one after another
("\big)\big]\big)"), and pdf.js gives them as one run. *Origin:* new. *Why:* the closing ")])"
of "((E_{N−i} − E_{N−i+1})[Tr(…) − Tr(B₍N−i+1₎(z)⁻¹)])_{i=1,…,N}" was three characters, over
`HANG_MAX_CHARS`, so it made a line of its own with the "−1" before it and the "i=1,…,N" after
it, which stood alone between the display and the sentence. *How it could go wrong:* none
known: text brackets have most of their box over their baseline.

**W-1351 The next row of a derivation, and a big bracket's top pieces.** *(New in WP-DR; S16
`equations`, changes W-92.)* A display row under a group that opens with a relation ("=", "≤",
"≈", …; its leftmost piece) and starts within the group's width joins it across up to a line
pitch, not only the join gap; so does a row of nothing but a built-up bracket's pieces ("⎡ ⎤")
within the width of the rows it joins (either above or below). A numbered row may so join a row
over it: the group keeps the number. *Origin:* new. *Why:* "E[|m_P − E m_P|^m] ≤ K_m … ≤ K_m
γ^{−m/2}(…)^m P^{−m/2}", "E[(gᵢ − E gᵢ)⁴] = E[(…)⁴] ≤ 8E[…] + 8E[…]" and "E[(wᵀA⁽¹⁾w − Tr A⁽¹⁾)…]
= ∑ … (13)" each came out in two pictures, cut between their rows (tall sums and brackets leave
more than the join gap between the rows' boxes); a bracket's top pieces made a picture of their
own. *How it could go wrong:* two displays one under the other, the second opening with "=" and
less than a line pitch away with no text between, become one picture; they are read together
either way.

**W-1352 A display sum with wide limits under it.** *(New in WP-DR; S3 W-213's `withLimits`,
W-11.)* A hanging sign's reach includes the limits set under it: the small runs whose top lies
under the sign's box and within `UNDER_LIMIT_EM` of its top, starting with those centred under
it and followed along their line (pieces within `LIMIT_CHAIN_EM` of each other). A hanging
sign that found no row of its own goes where a placed sign beside it on its baseline goes (∑∑,
each with its own limits). *Origin:* new. *Why:* in "∑_{p ∈ P₂(2k), p ≤ Ker(i)} ∑_{i₁,…,i₂ₖ ∈
{1,…,P}} E[…]" the limits are wider than the signs, so "E" stood 2 em from the second ∑ and the
two sums made a row of their own: the display came out as three pictures (the sums, the limits,
"E[…]"). *How it could go wrong:* a limit line under a sign that also runs under the next
sign's limits widens both; both belong to the row anyway.

*(Changed in WP-DR, later the same round; S16 W-92.)* A sign that took its limits onto its line
still hangs when S16 asks whether a display touches the sentence above it, and so does a big
sign known only by its box (`hangsByBox`: one character, no letter or digit, at least
`HANG_BOX_EM` em tall, hanging from a baseline at its top; an integral from a font with no
Unicode map, read as the modifier letter "ˆ"). A piece two displays both hold goes to the one
whose other lines lie nearest its middle, and the other's box shrinks back to its own lines
(`shareOutPieces`). *Why:* an integral joined with its lower limit was no longer one of S5's
marks, its ascent box reached 1.3 pt over the sentence line above, and the display "∫ :u²: dx =
lim ∫ :(π_N u)²: dx," fell back to text; under it, the integral of one numbered display was
also taken by the display below, which then began higher and was read first. *How it could go
wrong:* a tall lone symbol of a picture's label hanging from its top is taken for a sign; it
only stops a display touching text, so the label stays where it was.

**W-1353 A slash over a relation is its negation.** *(New in WP-DR; S3 `negations`, W-12.)* A
run ending in "/" whose end lies over the start of a run on its baseline that opens with a
relation (W-12's table: "∈", "=", "≤", "⊂", …) is TeX's \not: the slash goes and the relation is
written negated ("∉", "≠", "≰", "⊄"). A space before the slash stays. *Origin:* new. *Why:* "with
l ∉ I and the rest" came out as "with l /" and "∈ I and the rest", two paragraphs: the slash's
run overlapped the "∈", and overlapping runs split the row. *How it could go wrong:* a fraction
slash set so tight that it overlaps a following "=" ("a/=b" in code) reads "a≠b"; TeX sets "/"
and "=" a thin space apart, not over each other.

**W-1354 Arrows and relations in stacked scripts.** *(New in WP-DR; S3 W-12's `stackScripts`.)*
Index text that W-12 orders (subscripts first, then superscripts, when the two are stacked over
one place) may hold arrows and relations ("λ↘0", "n→∞", "i≤N") as well as letters, digits and
signs. *Origin:* new. *Why:* "f̂^{(RF)}_{λ↘0,γ}" read "f̂_λ^(_{RF}↘0^)_,γ" with the scripts
interleaved: "↘" was no index text, so the stack was left in x order. *How it could go wrong:*
none known: a big delimiter's piece is still not index text.

**W-1355 Hairlines in equation pictures are drawn two pixels thick.** *(New in WP-DR; S16 float
pictures, W-92.)* In an equation's picture, every pixel of ink (darker than `STROKE_INK`) with
paper (lighter than `STROKE_PAPER`) right above and right under it, the ink of a level stroke
one pixel thick, is copied onto the pixel under it. *Origin:* new. *Why:* at 3 pixels a point a
minus sign, the bars of "=" and "≤" and a thin fraction bar are one pixel thick; a reader that
shrinks a wide equation to a small screen picks rows of pixels, and on a 480-pixel screen
"E[(gᵢ(z) − E[gᵢ(z)])⁴]" lost its minus and "≤" read as "<". A two-pixel stroke is kept at any
scale from one half up. *How it could go wrong:* letters' level hairlines (serifs, the bar of
"e") get a little heavier; two strokes one pixel apart merge (they are far apart at 3 pixels a
point). A picture shown at under half its size still loses strokes.

**W-1356 Latin Modern's maths fonts.** *(New in WP-DR; S2, changes W-1300 and W-1340.)* The
symbol and maths-italic fonts W-1300 and W-1340 read by their codes include Latin Modern's
("LMMathSymbols10-Regular", "LMMathItalic7-Bold"), which use TeX's OMS and OML encodings as
Computer Modern's do. *Origin:* new. *Why:* across 234 maths papers every symbol code left after
W-1300 ("x 7→ y", "λ 6= 0", "`(w)" for ℓ(w)) was in a Latin Modern font; one paper had 58.
*How it could go wrong:* none known: the names are Latin Modern's own maths fonts.

**W-1357 A comma after a radicand.** *(New in WP-DR; S3 W-1344.)* A comma, semicolon or full
stop at a radicand's end is not under the root, whether it is a run of its own under the end of
the rule or the end of the radicand's last run past the rule; the closing bracket stands before
it. *Origin:* new. *Why:* "K/max{√(t+1), √(T−t)}" read "max{√(t+1,)√(T−t)}". *How it could go
wrong:* a radicand that truly ends in a stop (none in maths).

*(W-1357, changed later in WP-DR.)* When nothing lies under a radical's rule but a run starts
at the rule's start and goes on past its end ("2, which puts it …" under a rule over the "2"),
the run's head is cut off at the rule's end by the run's mean character width, when the cut
falls after a character that is no space, and is the radicand. *Why:* a producer that writes
the radicand and the rest of the sentence as one run left the "√" a line of its own over
"z = 4 2, which …". *How it could go wrong:* a run with very uneven character widths is cut a
character off; the text is kept either way.

**W-1358 A paragraph's last line is no display.** *(New in WP-DR; S16 `equations`, changes W-92.)*
A short line rich in maths is not a display when it opens with a prose word (lower case, three
letters or more, not a maths word), starts where the line just over it starts (within 0.2 × B),
lies within `PARAGRAPH_END_GAP_EM` of it, and that line is prose (three lower-case words or
more) running to the column's right. *Origin:* new. *Why:* a list item's body is set in from
the column, so the last line of an item, "ensure λ̃(λ) = λ∗.", was inset and over 30 % maths,
and was drawn as a picture after the list, cutting the item at "to". *How it could go wrong:* a
display set flush with the text and with no skip over it, opening with a word ("and x = 1"),
stays in the text (its characters are kept).

**W-1359 A line ending on a relation runs on.** *(New in WP-DR; S9 `boundarySignal`, changes
W-36 (a).)* A line that ends no sentence and ends on a relation or operator sign (" =", " ≤",
" +", …) is inside a sentence whatever the next line starts with, so the step to the next line
is measured less the room its tall ink takes (W-36 (a), WP-M). *Origin:* new. *Why:* "this
yields E[L(f̂)] =" was followed by "L(f̂) + O(P⁻¹) as N, P → ∞ …", whose scripts widened the step;
the capital L made it a new paragraph, which left the list and took the page's notes before it.
*How it could go wrong:* a paragraph that truly ends on a sign (a code fragment) runs into the
next when the step between them is small.

*(Changed in WP-DS, W-1384.)* So does a full line ending no sentence when tall ink opened the step.

**W-1380 A big radical's radicand is bracketed.** *(New in WP-DS; S3 `radicals`, changes W-1344.)*
A radical from an extension font, which already hangs on its row (W-11), stays where it is, but
its radicand is bracketed by W-1344's test as a small radical's is. A level rule under the
radical's own, within its span and less than 1.5 em under it (a stacked fraction's bar), makes
the radicand more than one symbol, and the closing bracket stands past the inner rule's end when
that reaches further than the terms. When the sign hangs and its radicand is stacked or in
smaller type (a fraction's terms, a sum's limits), the closing bracket takes the line of the
nearest full-size run beside the sign. *Origin:* new. *Why:* "√(2/ℓ)" and "√(2/P)" were set with
a big radical over a stacked fraction and read "√2/P", the root over the numerator only; under
"‖w‖" the root's extent was lost the same way. *How it could go wrong:* a rule under the radical
that is no fraction bar (an overline inside the radicand) brackets a one-symbol radicand; the
reading stays right.

**W-1381 A script with no Unicode form is markup.** *(New in WP-DS; S3 `scriptText`, S11, S18,
changes W-1346.)* A script that Unicode has no raised or lowered characters for is held in the
run's text between script marks (three Unicode noncharacters, never in a PDF's text) instead
of the plain "_(…)" / "^(…)" form; S11 and S18 cut a run at the marks and make each script a
superscript or subscript span, nested as the marks nest: a script inside a script (a
subscript run's own marked subscript, "p_I" under "δ") is a span inside the span, two levels
at most. Any text written without markup (an
equation picture's alt text, anything else `escapeXml` writes) gets the plain form. *Origin:*
new. *Why:* subscripts nested in other scripts ("E_{D}", "d_{K}") reached the page as a literal
underscore and brackets, 16 times in one paper. *How it could go wrong:* a stage that compares
run text with a pattern sees the marks; the atom and trailing-script patterns accept them.

**W-1382 A fraction's terms are its line's ink.** *(New in WP-DS; S3 `stackedFractions`, S9.)* A
run made of a stacked fraction's terms (W-1303) keeps the top and bottom of the terms' ink, and
S9 measures a line's reach over and under its baseline from that ink as well as from its box.
W-36 (a)'s allowance for tall ink between two lines inside a sentence is measured against each
line's own plain letters (no scripts, no hanging signs, no stacked terms), with the other line's
reach standing in when a line has none. *Origin:* new. *Why:* a fraction set in a line has the
line's size and box, so the step it opened to the next line looked like a paragraph gap: eleven
sentences broke before a line with a fraction or a sum's limits in it. *How it could go wrong:*
two paragraphs whose lines both hold fractions, with a gap only as wide as the fractions'
reach, read as one; the sentence-end test (W-36) still splits them.

**W-1383 A wrapped line set a hair in goes on.** *(New in WP-DS; S9 `segmentEnd`, before
W-740.)* A line that starts up to `NUDGE_EM` × its size further in than a left of its segment
(past `SAME_LEFT_TOL`), after a line that ended no sentence and had no room for the next line's
first word, stays in the segment. *Origin:* new. *Why:* TeX puts a null delimiter's space
(1.2 pt) before a fraction that opens a line, so the line stood 1.5 to 2 pt in from the column's
left and the paragraph broke there. *How it could go wrong:* a paragraph indented by less than
a quarter em, after a full line ending in no stop, joins the paragraph above; indents are an
em or more.

**W-1384 A step opened by tall ink.** *(New in WP-DS; S9 `boundarySignal`, changes W-1359 and
W-36 (a).)* A line that ends no sentence and had no room for the next line's first word is
inside a sentence whatever the next line starts with when either line's ink reaches past the
other's plain letters by more than `TALL_INK_EM` × the smaller size (W-1382): the step is then
measured less that reach. *Origin:* new. *Why:* "… when the right hand side" was followed by
"(cK(x,x)‖y‖)/P is small"; the line opening with a bracket or a capital was not in the
sentence, so its fraction's step split the paragraph. *How it could go wrong:* a paragraph ending
on a full line with no stop, followed by one opening with tall maths across a narrow gap, runs on.

**W-1385 A line stands on its standing type.** *(New in WP-DS; S3 `makeLine`, changes W-12.)* In
a line with a hanging sign (W-11), the reference baseline and size come from the other runs of
full size (at least `SUPSUB_SIZE_RATIO` of the largest, hanging or not) when there are any, not
from the hanging signs, whose baseline is at their top. *Origin:* new. *Why:* a display row's
closing piece cut off at a tab (")²] ,") took its big brackets' baseline, so its comma became a
subscript and the piece a line of its own outside the display's picture, and the rest of the
row was cut at the picture's right edge. *How it could go wrong:* a line of hanging signs and a
lone full-size run stands on that run; the signs keep their places.

**W-1386 A display row's closing piece.** *(New in WP-DS; S16 `rowMate`, changes W-302.)* A piece
with no letter in it on a display row's baseline that starts within B of the display's right
edge, or ends within B of its left, is that row's, however far it reaches out. *Origin:* new.
*Why:* the brackets, exponent and comma closing a row (")²] ,") reached past the display's
width and were left as text after the picture. *How it could go wrong:* an equation number in
brackets with no digits ("(*)") set close to the display joins it; numbers are taken first.

**W-1387 A display row with a hanging sign is in no column.** *(New in WP-DS; S16 `frames`.)* A
line holding a hanging sign (W-11, or known by its box) and fewer than three lower-case words of
three letters or more is not counted when column frames are measured. *Origin:* new. *Why:*
after W-1385 a sum's row stands at body size on its own baseline; three centred sums made a
frame of their own, displays measured against it were no longer inset, and stayed text. *How it
could go wrong:* a column of such rows (a table of sums) is no frame; its lines are measured
against the page's text.

**W-1388 A sum's lower limit begun beside its row.** *(New in WP-DS; S16 `equations`, changes
W-92.)* The next piece of a display's row joins it within 1 em across when it stands on the
row's baseline or on the baseline of one of the row's scripts. *Origin:* new. *Why:* with the
sum's row on the sum's baseline (W-1385), the start of its lower limit ("p ∈" before "P₂(2k)")
was no longer level with the row, and the display's picture lost it. *How it could go wrong:* a
piece of text a script's depth under a display and within an em of it joins the picture; text
with prose words never joins.

**W-1389 A mark drawn over a letter.** *(New in WP-DS; S3 `clusterByBaseline`, changes W-11.)* A
run of one glyph with no letter or digit (":" over "P", TeX's decorations) that overlaps another
run on the same baseline stays on that run's line, as accents do. *Origin:* new. *Why:* "p ∈ :P:
(2k)" was cut into three lines ("p ∈ :", "P (2k), interchanging …", ":"), which S9 set as a
paragraph, a block quote and a lone ":". *How it could go wrong:* two glyphs printed over one
another as a correction both stay; their text is kept either way.

**W-1390 A display between two list items.** *(New in WP-DS; S16 `placeFloats`, changes W-302's
placing.)* A float with no caption whose middle lies between two items of a list on its page
(the earlier item's last line there ends above it, the later item's first line starts below
it, both level with it across) splits the list there; the float is placed after the first part.
S10 keeps each item's lines for this. *Origin:* new. *Why:* a display that ended a proof's first
bullet was placed after the whole list, after the second bullet's opening words. *How it could go
wrong:* a float beside a list, in another column, overlaps the items across; the split leaves
the items in order.

**W-1391 A number whose row an earlier display took.** *(New in WP-DS; S16 `equations`, changes
W-92's numbering.)* When every piece of a numbered row already belongs to a display made before
it (W-1388 takes a last step "= δ." set on the baseline of the row above's subscript, the number
"(42)" on the step's row), the number goes to that display if it has none, not left as a line of
text. *Origin:* new. *Why:* with W-1388 and W-1385, three numbered displays of a paper lost their
number to a right-set paragraph before the picture; one had lost it before this round too. *How it
could go wrong:* a display holding pieces of two numbered rows takes the first number; the second
stays text, as before.
**W-1360 A footnote at a page's foot is no folio and no running head.** *(New in WP-DK; S5,
`citedMarks` and `noteRow` in `src/stages/s5-furniture.ts`, before W-18 and W-19.)* A bottom row
that `findCandidates` would take as a furniture candidate stays in the text when it is a note:
its first piece (left to right) is a number of 1 to 3 digits that the same page cites as a
superscript run (S3's `script` "sup"), and its second piece opens with a letter and has at least
two words ("9 ⇥ This monograph includes …"). *Origin:* new. *Why:* books that set their notes at
the page's foot with no folio under them, the number a tab before the note, had the last note
of a page taken as furniture: bare numbers at one place on many pages look like folios (W-18),
and a note that cites the same source again ("Council minutes, 15 May 2008") repeats once its
digits become "#" (W-19). The notes were dropped, or their text joined the note above without
its number, and the drop ledger flagged them as "furniture printed on one page only". On two
open sets of typeset books and press publications (316 PDFs from 70 publishers), 17 PDFs from
10 publishers changed, all by keeping notes: words the checker misses in them fell from 6,159
to 4,276, none went missing (two hyphen halves now joined aside), and 2 more books read well. *How it could go wrong:* a page
whose folio line is a number the same page cites as a superscript, followed by two or more
words ("9 ⇥ Book Title" on a page that cites note 9), keeps that line as text; a folio line on
a page that cites no such number is untouched. Top rows are never asked: notes go at the foot,
and a paper's running head ("2 ⇥ A. AUTHOR AND B. AUTHOR") on a page whose mathematics has an
exponent 2 would pass as a note. A kept note is placed as S8 and S15 find it: where
S8 does not take it into the page's note zone, it stays as small text in place.
*(Changed in WP-GL, W-1840.)* The mark may have four digits, in any script, and the rule asks more
rows than these (below).

**W-1840 The last note of a page, however short.** *(New in WP-GL; S5, `noteLead` and `noteRows` in
`src/stages/s5-furniture.ts`; widens W-1360.)* W-1360 saw only a number set apart from a text of two
words or more. A bottom row is a note too when it (a) opens with a raised mark (a number, a letter
or a reference sign, S3's `script` "sup") with text after it, in type smaller than the body, but not
with a fraction's numerator ("⁷⁄₈" at the start of a table's row); (b)
opens with a number in the note's own size, with or without a full stop or bracket, that the page
cites as a superscript, with two words after it (a tab, full stop or bracket between, or another row below it), or any text
when it is small type right under a line of its size: "18 A. Author" alone at the foot of a page
that cites note 18 is a folio and a running foot; (c) opens with the number that follows the note's right above it ("12. …", "13. Ibid.");
or (d) goes on from a note's row: small type of its size, within `HEAD_WRAP_GAP` × size below it.
A folio that counts the pages ("3 of 13" in a book of 13) is no note, whatever the page cites. A row
with a bare number set apart in it is a running foot, not (d); a bare number at the end of a
note's row can still be a folio (W-18), never a running head. When the notes at
a page's foot have `COLUMN_MIN_ROWS` numbers or more that stand apart from their text, each goes on
its text's line (`joinNoteNumbers`): S6 took them for a narrow column and read it before the notes. Not when a
note runs across the gutter of a text set in columns: S8 does not see such notes whole. With its last note kept, a page may end in short notes
under the columns, then a note as wide as the page, then a short one again. S6 cuts such a foot into
bands, and S8 looked only at the last, so the notes above it stood in the text and took the end of a
sentence that ran over the page. The regions under a band that has a note zone (W-33) are therefore
notes too (S8 `splitFoot`) when every one is wholly in small type and opens with the number that
comes after the last note's above it; if one does not, S8 reads the page as before. A caption
(W-81) set in small type under a page's text never runs the last page's open note on: S8 took it and
its table's title into the note, and the table lost it, or stood where the note was. And on a
right-to-left page, a small line read from the left (W-13: more Latin letters than its own, as with a
web address) that ends with a raised number is a note: S8 reads it from the right (`readFromMark`),
so its number opens it. The kept notes do not set the left edge of the text above them: where a
region's most common left is mostly theirs and further left (text in a box over notes at the margin),
S7 reads the region without them (`textEdges`), or the box's lines count as indented. *Origin:* new.
*Why:* in books that print no folio under their notes the last note stands at one place on every page, and "13. Ibid."
or a short source repeats once its digits are "#" (W-19), or its number counts with the pages
(W-18). Books by five publishers lost up to 145 lines each, and with them the notes' links.
*Could go wrong:* a running foot in the notes' size, set right under them with no number apart,
stays as the last note's text. A note that goes on from the page before with no note opening above
it is not seen, and its last line can still be dropped. A small table under the notes whose first
cell is the next number reads as a note.

**W-1845 A number wrapped alone onto a line is its note's end.** *(New in WP-GL; S15
`wrappedNumber`; changes W-71.)* "… London, 2019, p." / "157." read as a note 157 with no text,
which stood in the page as a paragraph. A number alone on its row under a numbered note goes on
from that note when the line above had no room for it, a marker or the zone's end follows, and it
is not the number that comes next. *Origin:* new. *Could go wrong:* a note whose number stands
alone, out of turn, under a full line and with no text of its own.

**W-1846 Small text of a page's foot does not cut a sentence.** *(New in WP-GL; S15 `footOfPage`,
`splitZones`; changes W-73 and W-74.)* A note that found no reference is put back after its page's
last block. When that is a paragraph whose sentence goes on in the next paragraph (it ends with a
comma or a hyphen, or it ends no sentence and the next one begins with a small letter or a digit),
the note stands after that paragraph, unless that one's last sentence is open as well, or the page's
last small text is itself broken off (in a letter, a comma or a hyphen) and may be what goes on
there; a word broken in two at the page's end goes first. A next paragraph that opens with the
number after the page's last note is the next note of a list, not the sentence's end. Each paragraph
of such a note stands on the page it is printed on, and a note that already ran on from an earlier
page runs on again (W-74) while its sentence is open. *Origin:* new. *Why:* with the short notes
back (W-1840), one more note stood in the middle of a sentence; notes of two pages stood together on
the first, and the end of the last one stood apart, a page on. *Could go wrong:* in a script with no
small letters the note stands where it did.

**W-1410 A limit moved for reading order is masked and kept where it is drawn.** *(New in WP-DU;
S3 `stackedLimit`, S16 `tightBox`; changes W-270.)* When W-270 moves a limit stacked under or
over a big operator to the sign's end, so it reads after the sign, the run keeps where it is
drawn (`drawnX`). The tight ink boxes S16 builds from lines, which both mask a display's
neighbours out of a picture and keep a display's own ink in it, use the drawn place. *Origin:*
new. *Why:* in a maths paper a sum's lower limit "p=1" was moved 14 pt right; the display below
masked the box over its bracket, which covered the limit's real ink, while the display's own keep
box sat 14 pt right of it, so the limit was blanked and the picture ended under the sign. *How it
could go wrong:* nothing that reads text changes; a limit's ink is now kept in its own display's
picture, and a neighbour's mask still covers where it is drawn.

**W-1411 A figure keeps its turned and outlined axis titles.** *(New in WP-DU; S2, S16
`panelsTogether`, `turnedBox`, `axisTitleShapes`; changes W-1337.)* (1) A run set aside as
turned (W-04) keeps its writing angle, and its box is where its glyphs are drawn: text read
upwards lies left of its origin, text read downwards right of it, both reaching up from the
baseline by its height. W-1337's sideways labels go by this box. *(Changed in WP-FR.)*
A turned artifact outside the figure stays out when its horizontal centre is within 1 B of
a page number marked as furniture in an outer corner (15% of each page dimension). (2) A row of small filled shapes
(each under 2 B each way: titles drawn as glyph outlines) just under or just over a figure,
within 2 B of its edge and with its middles across the figure, is drawn into its picture, unless
a line of text not of the figure crosses it or lies between it and the figure, more such shapes
lie within B beyond it (the first of several lines), or a word of it (shapes closer than B) is
wider than `AXIS_TITLE_MAX_SHARE` of the figure. (3) Turned runs whose middle lies across a
figure and which reach to within 2 B of its bottom or top edge, or into it (tick labels set
slanting or upright under an axis), with no text line between and no other float nearer (a
table or grid chart included; one they hang under before one they reach into the top of), are
drawn into its picture. *Origin:* new. *Why:* in a maths paper four
charts lost their axis titles: the y titles "Test error", set upwards, were cut in half because
their box was taken right of the origin, and the γ titles under the plots, drawn as outlines a
few points under the tick labels, were left out; with the turned boxes right, slanted tick
labels under one chart no longer reached into the chart below them, which had taken them in by
the old box, so (3) gives them to their own chart. *How it could go wrong:* a short outlined line
of a caption set just under a figure, a word at a time, is drawn into the picture; text written
at another angle than ±90° gets a box that is only as right as its height.

**W-1412 A section's number is not an equation's.** *(New in WP-DU; S18 `placeLinks`; changes
W-103.)* A link whose text is a bare number ("2", not "(2)") goes to the equation of that number
on its destination's page only when nothing says it names something else: not when a kind word
other than an equation's comes just before it ("Section ", "Theorem ", "Appendix ", "§"), nor
when the destination lands on a block that is not an equation and opens with that number as its
label (the head "2. Setup"). "Eq. 2" and "equation 2" still go to the equation. *Origin:* new.
*Why:* in a maths paper "Section 2" in the outline of the paper went to display (2) on the
section's first page, not to the head "2. Setup" its destination named. *How it could go wrong:*
a paper whose equations are cited as bare numbers and whose destinations land on a numbered head
of the same number ("see 2", landing on "2. Setup" while meaning display 2) keeps the head.

**W-1440 An uncaptioned figure reaches its caption past its panel labels.** *(New in WP-DW; S16
`panelLabelsUnder`; changes W-114 and W-1337.)* Rows of panel labels ("(a) Ridgeless", "(b)
Variance": W-300's form, body size or smaller, most of each over the figure) that start within
`CAPTION_MAX_GAP_LP` line pitches of the figure's foot, row after row, count as part of the
figure when it looks for its caption, and when a figure with no caption looks for the panels
above it to merge with. *Origin:* new. *Why:* in a maths paper three figures whose labels sat
between picture and caption found no caption: the caption was two line pitches below the labels,
not the picture, so the figures came out with empty alt text and the caption as a loose
paragraph; two rows of panels with labels under each came out as two figures. *How it could go
wrong:* a figure over a numbered list set in small type ("(a) …") under it reaches the next
figure's caption below the list.

**W-1441 Panel labels come after the caption's words.** *(New in WP-DW; S16; changes W-1337.)*
The panel labels W-1337 joins into a caption go after its own words, on a line of their own, so
the caption opens with its label ("Figure 3."). *Origin:* new. *Why:* they went first, so the
caption read "(a) Ridgeless (b) Variance Figure 3. …". *How it could go wrong:* a caption that
refers to its panels by position only ("left", "right") reads them last.

**W-1442 A link is looked for on every page a block's text is on.** *(New in WP-DW; S18
`pageBlocks`, `wrapAt`; changes W-103.)* (1) The page carried by page markers runs on from one
inline list of a block to the next (a list's items, a table's cells): an item after a page turn
is on the page the turn set. (2) A block with source lines on a page but no marker of it (the
paragraph ran on past a figure at the next page's top, whose marker went with the figure) is a
candidate for that page's links too; it is searched whole, and only with the words around the
link, never by the link's text alone. *Origin:* new. *Why:* seven links in a maths paper were
dropped: list items after a page turn were read as on the list's first page, and a paragraph
that ran on past a figure had lost its page marker. *How it could go wrong:* a link whose words
and surroundings occur in the loose block and on its page too lands in the first of the two.

**W-1443 A caption never links to its own figure.** *(New in WP-DW; S18 `wrapAt`; changes
W-103.)* A link to a figure is not placed in that figure's caption. Found in the caption after its
line's own text (a PDF link set in the caption itself), the link wraps nothing; found by its words
alone, the caption is passed over for the body's mention. *Origin:* new. *Why:* the body's
"Figure 3" link was found in the caption's "Figure 3." first, so the caption linked to itself and
the body's mention had none; and a caption's own link, passed over, then landed on the same
number in the text around ("§3.4"). *How it could go wrong:* none known: a figure that links to
itself is never useful.

**W-1460 Brackets facing away from a link.** *(New in WP-EC, S18 `snapAnchor`, changes
W-103.)* Before pairing brackets, trim a closing bracket at the start of a link or an
opening bracket at its end along with stray punctuation. A PDF rectangle may reach back
into a parenthesised year before a title or forward into a panel label after a figure
number. Leave the marks in the paragraph. Doing this first lets the citation inside
recover its own matching bracket. It also lets W-1332 recognise the figure number in
"Fig. 1(c)" when the rectangle covers "1(". In bidirectional text a bracket may precede
another citation in reading order but lie to its right on the page. If one link covers
"2" and another covers "2[]1", keep the whole group linked when its preceding text
matches, both links lead to the same place and a number remains unlinked.
*How it could go wrong:* a link split across
lines can have a bracket belonging to the other line. A shortened number may match another
occurrence if the context is ambiguous.

**W-1444 A reference number does not take the small word after it.** *(New in WP-DW; S18
`anchorInBox`.)* A link's text that is a reference number ("4.1", "C.16", "3b") followed by a
lower-case word of one to three letters, after a kind word ("Section", "Theorem", "Figure"), is
the number alone. *Origin:* new. *Why:* a link rectangle a little wider than its number reached
the next word's first letters, and "4.1 is" became the link text. *How it could go wrong:* a
link that really covers the number and a short word ("4.1 of") loses the word from its text;
the word stays in the paragraph.

**W-1445 A URL broken over a line end joins without a space in a reference too.** *(New in
WP-DW; S11 `urlContinues`, S16 `glue`; changes W-40.)* W-40's test is shared with the reference
list's own line joins, and also joins a URL whose line ends at a dot when the next line goes on
to a path ("www.example." + "org/x"), and a scheme alone at a line end ("https:" + "//…").
*Origin:* new. *Why:* the references of a maths paper set URLs with spaces inside, so the links
read "https://example. org/ abs". *How it could go wrong:* a URL that ends a sentence with a
dot, followed by a line that starts with a word and a slash ("and/or"), is joined to it.

**W-1446 A numbered head set whole in its own line is a heading.** *(New in WP-DW; S14
`numberedWholeHeads`.)* In a book with no outline, a paragraph that is a section number with at
least two parts ("2.1", "B.2", "C.3.4"), then a short title (within `HEADING_MAX_WORDS` and
`HEADING_MAX_LINES`, no sentence inside it, ending in nothing, "." or ":"), all set in bold,
italic, small caps or capitals (its Latin letters; maths runs in it do not count), is a heading
when a heading with the number it continues ("C.3" for "C.3.4") or a sibling's number ("B.1"
for "B.2") came before it: one level under the parent, or the sibling's level. *Origin:* new.
*Why:* conference papers set their subsections in body size, bold or capitals, with the number
before them; without a size cue or a run-in, eight heads of a maths paper were read as
paragraphs and were missing from the contents. *How it could go wrong:* a numbered bold line
that is a statement or a list point ("2.1 Results are bold") becomes a heading.

**W-1447 The contents go one level deeper for numbered sections.** *(New in WP-DW; S14
`buildNav`, S18 `toPoints`; changes `NAV_MAX_DEPTH`.)* An entry one level under
`NAV_MAX_DEPTH` stays in the nav when its label opens with a section number of three or four
parts ("C.3.1 …"). *Origin:* new. *Why:* the deepest numbered sections of a paper's appendix
were left out of its contents. *How it could go wrong:* a deep contents tree in a long manual is
harder to page through on a small screen.

**W-1448 A gap inside a statement is no scene break.** *(New in WP-DW; S10 `gapInStatement`;
changes W-70.)* A gap between two blocks is not a scene break when the block before stops
mid-sentence, the block after opens in lower case or with a statement's label ("Theorem 2.",
"Proof."), or either block is a list, a verse block, small type or a centred one-line paragraph.
*Origin:* new. *Why:* the space a paper leaves around displays, lists and statements was read
as a story's break: 40 rules in one paper. *How it could go wrong:* a novel's scene break after
a line ending in a comma, or before a one-line centred paragraph, is missed. The paragraph after such a gap is marked (`statementGap`), and W-42's face cue reads it as
after a break, as it did when the gap was one: a short line before it introduces no text.

**W-1449 A book of statements and proofs has no scene breaks.** *(New in WP-DW; S10
`statementBookGaps`; changes W-70.)* When at least `MATHS_STATEMENTS_MIN` paragraphs open with a
numbered statement's label (theorem, lemma, proposition, corollary, definition, remark,
assumption, claim, conjecture, example) and at least one with "Proof", every gap scene break
becomes the next paragraph's space before. Screenplays keep their own rule. *Origin:* new.
*Why:* a paper's gaps between its parts are layout, not breaks in a story. *How it could go
wrong:* a novel that quotes three numbered theorems and a proof loses its gap scene breaks
(ornament breaks stay).

**W-1450 An abstract is not a quotation.** *(New in WP-DW; S14 `abstractUnquoted`.)* The
paragraphs after a heading named Abstract (or Summary, Résumé, Resumen, Resumo, Zusammenfassung,
Sommario, Riassunto), up to the next heading, are never block quotations. *Origin:* new.
*Why:* a two-column paper sets its abstract indented on both sides, which W-39 read as a
quotation. *How it could go wrong:* a real quotation inside an abstract is set as body text.

**W-1451 A lone numbered point among numbered paragraphs is a paragraph.** *(New in WP-DW; S10
`loneAmongParagraphs`; changes the list rules.)* A list of one item numbered in digits ("(3)")
becomes a paragraph when another paragraph on the page, not a list item, opens with the number
before or after it in the same form ("(2) …", "(4) …"). *Origin:* new. *Why:* the steps of a
proof typeset as paragraphs came out as one-item numbered lists where a step was short. *How it
could go wrong:* a real one-item list next to a paragraph that happens to open with the
neighbour number ("(2) was shown …") loses its list.

**W-1452 Lines with formulas are not verse.** *(New in WP-DW; S9 `isVerse`; changes W-38.)* A
run of lines of which half or more carry a relation sign between spaces ("=", "≤", "<"), and
that carries a sentence's small English word ("where", "that", "on", …), is never verse;
equations set one to a line, with no such word, keep W-1103's reading. *Origin:* new. *Why:* a two-line "where c̃ = …" after a display came out as a poem. *How
it could go wrong:* a poem about arithmetic ("one and one = two") on every second line is set
as prose.

**W-1453 A display's first row is not a quotation.** *(New in WP-DW; S9 `attributes`; changes
W-39.)* A one-line block set in from the margin that ends on an operator or relation sign
("… y +") is not a block quotation. *Origin:* new. *Why:* the first row of a display set as text
came out as a quotation. *How it could go wrong:* a one-line quotation ending in "+" or "=" is
set as body text.

**W-1454 Running text is no heading on weak cues.** *(New in WP-DW; S10 `headingCandidate`;
changes W-42.)* A paragraph whose only heading cues are "centred" and "after a short page" is no
candidate when it holds a maths sign ("=", "∈", "→", "≤") or ends with a word that never ends a
title ("by", "of", "the", "where", …, English only). *Origin:* new. *Why:* "For any z ∈ C \ R⁺,
we define … by" at the top of a page after a short one came out heading-like. *How it could go
wrong:* a centred title holding an arrow ("Paris → Rome") after a short page stays a
paragraph.

**W-1455 A title page's affiliations are the author line's notes.** *(New in WP-DW; S15;
changes W-1304.)* The text at a title page's foot that opens with one of the author line's marks
("*Equal contribution ¹Chair of …") is cut at each of those marks into notes, set after the
author line and linked from the mark's first place in it. Text with no mark stays small text at
the page's foot. *Origin:* new. *Why:* the affiliations came after the paper's first section's
list as small text, with nothing linking them from the authors' marks. *How it could go wrong:*
a mark that is also an exponent in the affiliation text ("37th" set raised) splits the note
there when the author line uses that mark.

**W-1456 A float waits for its sentence's end.** *(New in WP-DW; S16 `floatsAfterSentence`.)*
A figure, table or algorithm placed right after running text (two lines or more) that stops
mid-sentence moves past the blocks that carry the sentence on (a display, a centred row, a
paragraph opening in lower case), at most `FLOAT_SENTENCE_MAX_BLOCKS`, to just after the first
that ends a sentence. When none does within reach it stays. *Origin:* new. *Why:* a figure at a
page's top came between "… as in Geman et al. (1992)", its display and "where …". *How it could
go wrong:* a float whose text before it was cut by a lost line moves after the next sentence
too.

**W-1457 A caption line runs on past a tall line.** *(New in WP-DW; S16 `findCaptions`; changes
W-114.)* A caption line that stops mid-sentence takes the next line when it opens in lower case
at the same start, up to `CAPTION_RUN_ON_STEP` sizes below (the usual reach is 1.6). *Origin:*
new. *Why:* a fraction in a caption's first line pushed the second line down, and the caption's
rest came out as a small paragraph after the figure. *How it could go wrong:* a caption that
stops mid-sentence over a body paragraph opening in lower case at the same start takes it.

**W-1458 A link opening a paragraph is found by its own line's words.** *(New in WP-DW; S18
`wrapText`; changes W-103, W-1331.)* A link at the start of its line takes the line above as its
context (W-1331); when that context is not found, the words of the link's own line before it
("Fig. ") are tried before none. *Origin:* new. *Why:* a "Fig. 3" opening a paragraph had the
paragraph before as its context, found nowhere, and with no context at all the link took the
first bare "3" on the page ("§3.4"). *How it could go wrong:* a short line start ("Fig. ") seen
twice on the page links the first one; before, the same happened with no context at all.

**W-1420 A row of maths set off from the text is a display.** *(New in WP-DV; S16 `equations`,
`setOffRow`, `leadInLine`; changes W-270.)* A row of a page that W-92's display test turned down
for its inset or its width is still a display when it is set off as one: at least
`SET_OFF_MIN_CHARS` characters, at least `SET_OFF_MATH_SHARE` of them in maths fonts or signs, a
relation or operator sign among them, no word of three letters or more as prose writes it, its
baselines within half a body size of each other, inside its column, and with a line of text over
it (and one under it, unless the column ends) at least `SET_OFF_LP` line pitches away, the pitch
measured on that column's own text lines. A word of prose alone at its column's left edge (one or
two words, one of three letters or more: the "and" between two displays) is never a piece of a
display, nor is a row that opens with a list label ("d)", "ii.", "3."): that is an item of a
list (a solution manual's "d) V = xXY :"). W-270's frame check takes a row out of a frame it
sticks out of on either side, not only on both. *Origin:* new. *Why:* a maths paper set nine
displays flush with the column or wider than 0.9 of it (an inline-sized maths row on a line of
its own, set off by display skips): they stayed lines of text with literal scripts, and one display that stuck out of a narrow frame
made by a stack of displays on one side only was half text in a blockquote and half picture.
*How it could go wrong:* a short line of formulas in a list of definitions set with display
spacing becomes a picture (its text stays in the picture's alt text); a line of code with "=" and
no English words, set off by blank space and mostly in a maths font, could too (code fonts are
not maths fonts, so it would need its signs to carry the share). Taking the display's lines out
of the text flow changes the book's paragraph statistics a little: the steps into and out of a
display written as text counted as paragraph spacing, so a book near `SPACED_MIN_FRACTION` can
fall under it (in the paper, two short lines between two displays then read as a verse block).

*(Changed in WP-DV.)* Rows that are displays only by W-1420 (set off, or W-92's only against the
frame they stick out of on one side) never go into a picture that the standard EPUB would shrink
below a legible size: a picture's width in body ems (with the `FLOAT_PAD_PT` it is cut with)
against `STANDARD_COLUMN_EM` (the 6-inch screen's characters per line at half an em each) gives
the scale it would be shown at, and when that is below `SET_OFF_LEGIBLE_SCALE` the W-1420 rows
in it are no longer displays and stay lines of text, and the pictures are made again without
them (up to three times; S3's scripts go back on their lines only once, on the last). The width
is the whole picture's, since an aligned derivation's rows, each narrow enough, can be too wide
together, as can a row and the display it runs into on its line or is joined to side by side
(W-92, WP-Q). What W-92 takes in, as a display's row or a line its picture reaches, it still
takes, as wide as before. As text such a row wraps at the reader's size with its scripts
written out; as a picture a 40 em row showed at about two thirds of the body size. *How it could
go wrong:* a wide row W-92 would not take stays as text with its scripts written out, and a
standard screen narrower than the 6-inch one shows a row just under the limit smaller still.

**W-1421 A lone mark by its display, and a lone stop, are dropped.** *(New in WP-DV; S16
`equations`, S9 `loneStop`, index.ts; changes W-1247.)* (1) A lone mark with no letter or digit
(")∣") that W-92 leaves out of every display as too small goes into a display beside it: its
middle within the display's height, at most B from its left or right edge. (2) A paragraph that
is one sentence stop (".", ",", ";" or ":") and nothing else, at least two line pitches from the
text over and under it and from any picture, is dropped to the drop ledger ("lone-stop"), as
W-1247 drops pieces of signs. *Origin:* new. *Why:* in a maths paper the ")∣" closing a row of a
display was left as a paragraph of its own after it, and a "." left invisible on a figure's page
(no ink) became a centred paragraph after the figure that W-68 then took for a scene break.
*How it could go wrong:* a mark that is a display's neighbour but not its own (an ellipsis or a
dash set beside it) joins its picture, still read in the alt text; a real one-character paragraph
standing alone ("." as a section ornament) is dropped and counted in the ledger rather than
written as a scene break.

**W-1422 A display's picture keeps its own ink and none of its neighbours'.** *(New in WP-DV; S16
`neighbourBands`, `inkBox`, `cropBox`; changes W-92.)* (1) Over an equation's own first row and
under its last, the strip of its crop that a neighbouring line reaches into is masked: from the
crop's edge to where the neighbour's ink ends (its line box, its runs' ink, and
`NEIGHBOUR_REACH_EM` of its size past them for scripts and a big sign's foot), but never into the
display's own ink (its own runs' boxes and ink, and any rule drawn within 0.15 B of them, as an
overline, each widened by 0.1 B for the stroke). A strip no neighbour reaches is left alone.
(2) A neighbour's ink box, where W-92's crop stops, takes a hanging big sign from the top of
its box (its baseline is the top of its glyph, so 0.76 em over it is too high); its foot, which
the box does not tell (a TeX extension font's box is 4 em tall for an inline "\big[" too), is
taken 0.22 em under its line's baseline. (3) A display holding a hanging big sign is drawn with
`HANG_PAD_EM` under its box, not 0.6 B, since such a sign draws down past its own box; across
the rest of the display (outside the signs' own columns, 0.5 B to each side) the strip past
0.6 B is masked, as the crop stood before (a proof's square drawn under the display's end).
*Origin:* new. *Why:* in a maths paper four display pictures carried a speck at an edge (a tick
of the line over it, a bracket's foot, a radical's bar of the next display), and one display had
its brackets' feet cut off by the radical under it. *How it could go wrong:* a display's own ink
that lies past all its own runs' boxes and is drawn with no rule (a big glyph with no box of its
own) can be masked where a neighbour comes close; a display with a hanging sign whose next line
is close takes a little more of it, which (1) then masks. A bracket's foot drawn further under
an inline big sign than a descender, in the line over a display, can still show in the
picture's top edge, as before.
The bleed check (`checkBleed` in `test/checks/checks.ts`) measures a run whose box starts less
than 0.25 em over its baseline, a sign hanging from it, from its box's top, as (2) does: from
0.85 em over a hanging sum's baseline it took the line under a display for prose inside a
picture that stops above the line's letters.
(4) *(Changed in WP-HC.)* W-92's test of which lines touch a display's ink, which draws a line
into the display's picture, measures a hanging big sign of the line tested by (2)'s ink box as well,
when that line has an equation number beside it (level with it, or under it within an em, as a cases
brace's rows stand round their number). A line without one keeps the reach: the last row of a long
sum, run on under the one above, stays in its picture. The display's own lines keep 0.76 em over and 0.22 em under each baseline: the inkBox foot is a
descender's depth, and an integral's, a brace's or a matrix bracket's ink reaches further down,
so measuring them so split matrices, cases and fractions into one picture a row. From 0.76 em over its baseline, a "\big(" in the row
under a numbered row (hanging from a baseline most of an em over its own row's) reached that
row's ink: the two rows became one picture with the upper row's number, and the lower row's
number was left as a line of text before the group. *How it could go wrong:* a hanging sign
whose ink rises above its box's top no longer draws the line over it into its display.

**W-1423 An end-of-proof square drawn as rules is written.** *(New in WP-DV; changed in WP-DX;
S2 `drawnProofMarks`.)* A square (sides within `PROOF_MARK_SQUARE` of each other, up to 20 pt)
drawn as one path or as four (two level rules a side apart and two upright ones at both ends),
with a side of `PROOF_MARK_MIN` to `PROOF_MARK_MAX` of the size of the text it stands by, its foot
on that text's baseline, no text after it for `PROOF_MARK_CLEAR` em on that baseline, and no drawn
ink between the line's end and it (a frame or tint round both does not count), becomes the last
character of that line: "□" for an open box, "■" for a filled one, set just after the line's last
ink, maths included (every run within `PROOF_MARK_LINE` em of the baseline: scripts and a
fraction's parts). *Changed in WP-DX:* the text it stands by was the last run that was not maths,
so a proof ending in a formula got its mark inside the formula ("≤□ e/P", "λ□ → ∞"); and a chart's
square markers beside a prose line, on its baseline, were written as "■" in the prose.
*Origin:* new. *Why:* TeX's amsthm draws its end-of-proof box as rules, which have no glyph in
the text layer, so every proof in a maths paper ended without its mark. Set where it is drawn
(flush right), the mark made a proof's short last line look full and the next head joined the
proof. *How it could go wrong:* a box drawn as rules after the last word of a line for another
use (a form's tick box after its label) is written as "□"; a drawn square over a column's text
at its baseline by chance (a small diagram) adds a mark to that line, unless other ink of the
diagram lies between them; a mark set after a leader or a rule drawn up to it is lost.

**W-1424 TeX's maths alphabets are written as Unicode's.** *(New in WP-DV; S2 `mathAlphabet`,
fonts.ts.)* A run in Computer Modern's symbol font (OMS: CMSY, Latin Modern's maths symbols),
EUSM or RSFS writes its capitals as script letters (𝒜…𝒵), in CMBSY as bold script; MSBM's
capitals and BBM's or DSROM's capitals and digits as double-struck (𝔸…ℤ, 𝟘…𝟡); EUFM's letters as
fraktur. Unicode's letters of those alphabets that live in Letterlike Symbols (ℋ, ℝ, ℭ…) are
used. CMMIB and CMBSY are bold. *Origin:* new. *Why:* the text layer gives these fonts' glyphs
as the plain letters of their codes, so a paper's script 𝒩(λ) read as the sample count N, its
expectations 𝔼 as E and its reals ℝ as R, and its bold 𝑷 as P. KOReader's default fonts draw
the script, double-struck and fraktur letters (checked on a screen shot); W-123 still writes bold
and italic maths letters as plain ones in markup. *How it could go wrong:* a document that set
plain capitals in one of these fonts (none was seen) gets maths letters; a reader without a font
for the block shows boxes, as for any maths letter the PDF itself names.

**W-1510 Script and double-struck capitals in TeX symbol fonts.** *(New in WP-EE,
S2, S3 and S11, extends W-1424.)* The capital slots of txsy and txsys draw script letters,
and those of txsyb draw double-struck letters. For numbered MnSymbol and MnSymbol-Bold
fonts use script and bold script respectively, only where the PDF's encoding names the
capital slot for the same capital. Check the original PDF character code before
ToUnicode substitution and the actual glyphs drawn under that exact
subset name on this page. The text layer may attach “= F” to the equals sign's font
id, so all uses of F must agree across the subset's font ids. Different encodings of the very same font put an
arrow shaft at the code for “R”. Keep the original run for measurements and use the
letter when writing inline text. In fractions and nested scripts resolve each
letter in its own font before combining the terms for reading. A fraction’s
first font says nothing about its denominator. *Why:* a script set and an ordinary variable can
otherwise both read “X”. *How it could go wrong:* a customised encoding of a symbol
font can reuse the name. A font without explicit capital names in the ambiguous family
keeps the original characters. Do not infer a script alphabet from a maths italic font.

**W-1425 An operator's name split by italic correction is one word.** *(New in WP-DV; S2
`operatorNames`.)* In a TeX maths-italic run, a capital and the lowercase letters after it,
split only by spaces, that spell one of `OPERATOR_NAMES` (Tr, Var, Cov, Corr, Pr) are written as
the one word. *Origin:* new. *Why:* "$Tr(K)$" is set with the capital's italic correction after
it and the text layer reads that gap as a space: "1/N T r(K)" in two papers. *How it could go
wrong:* the product of a capital and a lowercase letter that spells one of the names ("T r" for
T times r) is written as the name; TeX sets it the same way.

**W-1490 Mathematical ellipses stay together on a line.** *(New in WP-EB, S11
`piecesOf`.)* Within one non-monospaced maths-font run, replace three spaced full stops
between commas with “…” and three spaced middle dots with “⋯”. Keep the following comma
against the ellipsis. Leave longer strings of dots alone. Only change the inline text
so display selection still measures the original runs. *Why:* a PDF may draw each dot
separately. The spaces in its text layer let a reader break a list or product in the middle
of the sign or put the comma on the next line. *How it could go wrong:* three separate
multiplication signs in a maths font could be intentional. Runs split across fonts or
lines are left as drawn.

**W-1426 A fraction set with a slash between small terms is one fraction.** *(New in WP-DV; S3
`slashFractions`.)* Small raised runs (scripts of W-12), a run that is only a slash ("/" or
"⁄") and small runs after it on or under the baseline, each within `SLASH_FRACTION_GAP` em of
the next, become one run on the line's baseline: "numerator/denominator", a term of more than
one word or sign in brackets (as W-1301). *Origin:* new. *Why:* \nicefrac, \sfrac and xfrac
set a fraction's numerator raised and small, then a slash, then its denominator small; W-12 took
the numerator for a superscript of what stood before it: "γ = ^P/N", "λ̃ = ^1/m̃(−λ)". *How it
could go wrong:* a superscript followed by a slash and a small subscript-like term that is not a
fraction ("x² / ₙ", rare) is written as a fraction.

**W-1427 A fraction in a script runs on from the script before it.** *(New in WP-DV; S3, after
W-1301 and W-1426.)* In a script, a run holding a fraction ("m/2") whose gap to the run before
it, a script of the same kind, is at most `NULL_DELIMITER_EM` of the line's size, has no space
before it. *Origin:* new. *Why:* TeX sets a fraction with its null delimiter space (1.2 pt) on
each side, wider than the space the text layer reads at a script's size, so "γ^{−m/2}" was
written as two scripts with a space between ("γ^{−} ^{m/2}"), and "K^{− 1/2}". *How it could go
wrong:* two scripts that a thin space truly separated, the second a fraction, are run together.

**W-2042 A float that ends inside the gutter is its column's.** *(New in WP-HK; S6, `regionsFor`;
changes W-114 and W-117.)* A float parts the columns above it from those below it only when it
covers the middle of a gutter; one that reaches into the gutter's blank range from one side and
stops short of its middle belongs to that column, when both columns read on past it: each has a
line at least half as wide as the column above the float's top and below it, with no line across
the page between (`readOnPast`). Where one column only starts or ends there, or holds only
labels, the float parts them as before: a caption over it or a box under it stays apart from
the text of its column. A displayed equation still parts them: the
blank beside it is often the one before a column of equation numbers, and without the cut a
number was read after the whole list it stands in. *Origin:* new. *Why:* the gutter is measured
from the lines of text, and a chart drawn a point wider than its column cut both columns into
bands: the text under the left column's charts came after the whole upper part of the right one.
*How it could go wrong:* a float set across both columns whose box was found too small, half of
it, no longer parts them; the column texts then run past it, each whole.

**W-2043 An opening quotation mark hung into the gutter.** *(New in WP-HK; S6 `hungQuote`, in `cut`;
beside W-211.)* A run that starts inside a gutter with an opening quotation mark before a word,
and with nothing before it on its line that reaches into the gutter, is the right-hand column's, when the rows next to it part at the gutter (`parted`: the nearest row
above and below has no run in it, and one of them has text that starts at the column's edge).
*Origin:* new. *Why:* some magazines hang the mark of a paragraph that opens with speech out to
the left of the column. The left column's line ends less than an em before it, so W-211 did not
hold, the row was read as a line across the page ("Zuvor hat Wahlver- „Wenn es zu …"), and the
columns were cut into bands there. *How it could go wrong:* a centred line across both columns
that starts inside the gutter between two rows of columns is read in the right one.

**W-2044 A line that runs into the next column's line.** *(New in WP-HK; S6 `overlapped`, in `cut`;
beside W-1270.)* A run that starts left of the gutter and crosses it, with its middle still in
the left-hand column, is that column's when another run of its row starts at the right-hand
column's edge (within 0.25 em) more than 0.25 em before the first one ends, and the rows next to
it part at the gutter, as in W-2043. *Origin:* new.
*Why:* a line full of small raised and lowered signs was set longer than its column and printed
into the next one; its row was read across the page, both columns were cut into bands there,
and the end of the left column was joined to the middle of the right one. The runs of one line
stand one after the other; two that overlap are two lines (but full-width punctuation set close
overlaps too, so the rows around are asked). *How it could go wrong:* a sign printed over a line
across the page, just at the right column's edge and between two rows of columns, cuts that line
in two.

**W-2118 The numbers of notes in a column of their own.** *(New in WP-HK; S6 `entryNumbers`, in
`regionsFor`.)* A column whose lines are nothing but numbers, at least two, each one more than the
one before and each on the row of a line of the next column, is read with that column, row by
row, when a line without a number stands between them. Each number then starts a paragraph (S9
`boundarySignal`, `Line.entry`), and lines under the
note's text are its own, neither at an indent nor verse. *Origin:* new. *Why:* endnotes with hanging
numbers and long texts left a clean gap between the numbers and the notes; the numbers were read
first, all in one line ("124 125 126 …"), and the notes had none, so their markers led nowhere.
*How it could go wrong:* a table's first column of running numbers joins the second one, which
is how its rows are read anyway. A listing or a manuscript that numbers its every line is left
alone; so is a list whose entries take one line each.

## 3. Constants

Sizes are in points unless marked "em" (× B unless marked "local", meaning the run or line size).

| Constant | Default | Rule | Notes |
|---|---|---|---|
| MIN_TEXT_CHARS | 20 | W-01 | |
| SCAN_IMAGE_AREA | 0.85 of page | W-01 | |
| ROTATION_TOL | 5° | W-04 | |
| OVERPRINT_TOL | 0.1 local em | W-06 | |
| SPACE_MIN_EM | 0.15 local em | W-08 | |
| SPACE_MIN_EM_FONT_CHANGE | 0.1 local em | W-08 | X4 round |
| TAB_GAP_EM | 0.8 local em | W-08 | |
| LETTERSPACE_UNIFORMITY | ±20 % of median gap | W-09 | |
| DROPCAP_MIN_RATIO | 2.0 | W-10, W-107 | relative to the text beside it; also × B |
| DROPCAP_MAX_LETTERS | 2 | W-10, W-107 | |
| DROPCAP_MIN_LINES / DROPCAP_MAX_LINES | 2 / 5 | W-10, W-107 | |
| BASELINE_TOL | 0.8 × smaller size | W-11 | |
| BASELINE_TOL_ACROSS_GAP | 0.25 | W-11 | changed in integration |
| SMALL_LINE_MIN_CHARS | 12 | W-11 | paper round |
| GUTTER_MIN_EM | 1.5 × larger size | W-11 | changed in integration |
| ROW_OVERLAP | 0.5 of smaller height | W-11, W-23 | |
| SUPSUB_SIZE_RATIO | 0.85 | W-12 | |
| SUP_RAISE_EM / SUPSUB_MIN_SHIFT_EM | 0.25 / 0.1 local em | W-12 | |
| OUTLINE_MIN_ENTRIES | 3 | W-14, W-87 | |
| OUTLINE_MIN_RESOLVED | 0.8 | W-14 | |
| FURNITURE_SCAN_LINES | 2 | W-17 | |
| FURNITURE_GAP_LP | 1.5 | W-17 | |
| PAGENUM_MIN_PAGES / _FRACTION | 3 / 0.10 | W-18 | |
| RUNNING_HEAD_MAX_WORDS | 12 | W-18 | |
| RUNNING_HEAD_MIN_REPEAT / _WINDOW | 3 / 12 pages | W-19 | |
| REPEAT_IMAGE_POS_TOL | 2 | W-21 | |
| REPEAT_IMAGE_MIN_FRACTION | 0.3 | W-21 | |
| WATERMARK_MIN_FRACTION | 0.5 | W-22 | |
| COLUMN_MIN_ROWS | 3 | W-23, W-24 | |
| COLUMN_CROSS_FACTOR | 0.15 of rows (min 1) | W-23 | |
| COLUMN_MIN_GUTTER_EM | 1.5 | W-23 | |
| COLUMN_NARROW_GUTTER_EM | 0.8 | W-117 | paper round |
| COLUMN_GRID_MIN_PAGES | 2 | W-117 | paper round |
| COLUMN_GRID_MIN_FRACTION | 0.25 of pages with rows | W-117 | paper round |
| COLUMN_GRID_TOL_EM | 1 | W-117 | paper round |
| COLUMN_GRID_ENOUGH_PAGES | 6 pages | W-117 | check round |
| COLUMN_MIN_SHARE | 0.15 of chars | W-24 | |
| COLUMN_MIN_CHARS_PER_ROW | 15 | W-24 | |
| BODY_GAP_MIN_FRACTION | 0.25 | W-29 | |
| SPACING_BAND_TOL | 2 pt | W-29 | |
| SPACING_BAND_FRACTION | 0.25 | W-29 | |
| PARA_SPACE_MIN_FRACTION | 0.03 | W-29 | |
| PARA_FACTOR | 1.8 | W-29 | |
| SPACED_PARA_RATIO / SPACED_MIN_FRACTION | 1.3 / 0.1 | W-29 | |
| SAME_LEFT_TOL | 1.5 | W-30, W-36 | |
| FULL_LINE_FRACTION | 0.8 | W-30 | |
| INDENT_MIN_COUNT / _FRACTION | 5 / 0.5 | W-30 | |
| INDENT_MAX_EM | 4 | W-30 | |
| RIGHT_EDGE_PERCENTILE | 95th | W-31 | |
| LOCAL_STATS_MIN_LINES / _DEVIATION | 10 / 2 em | W-32 | |
| LOCAL_BOOK_MARGIN_LINES | 2 | W-32 | changed after KOReader review |
| SAME_SIZE_TOL | 0.05 | W-28a (W-33, W-39, S5, S9, S16) | replaces NOTE_MAX_SIZE_RATIO 0.92, SMALL_TEXT_RATIO 0.9, SAME_SIZE, SIZE_DIFF (WP-M) |
| NOTE_STEP_LP | 1.35 × LP | W-33 | changed in integration |
| NOTE_GAP_LP | 1.0 | W-33 | |
| NOTE_SIZE_MIN_PAGES | 3 pages | W-1210 | new in WP-BT |
| FIT_SLACK_EM | 0.25 | W-34 | |
| LINE_STEP_TOL | 0.2 | W-36 | |
| SAME_ROW_EM | 0.5 | W-2035 | em of the region's main size |
| SIZE_CHANGE_RATIO | 0.25 | W-36 | |
| JUSTIFY_EDGE_TOL | max(1.5 pt, 0.15 em) | W-36, W-37 | |
| VERSE_MIN_LINES | 2 | W-38 | |
| VERSE_INDENT_STEP_EM / VERSE_MAX_INDENT | 1.5 / 3 | W-38 | changed after KOReader review |
| CENTER_TOL | 0.15 of side gap | W-39 | |
| RIGHT_ALIGN_RATIO | 1.8 | W-39 | |
| BLOCKQUOTE_MIN_EM | 1.5 | W-39 | |
| HEADING_MAX_LINES | 3 | W-42 | |
| HEADING_MAX_WORDS | 20 | W-42 | |
| HEADING_SIZE_RATIO | 1.15 | W-42 | |
| ORPHAN_LINES | 5 | W-45, W-47 | |
| OUTLINE_TITLE_MATCH | 0.8 | W-54 | |
| MAX_HEADING_LEVELS | 3 | W-56 | |
| MIN_CHAPTERS | 3 | W-56 | |
| FRONT_MATTER_PAGES | 6 | W-56, W-89 | |
| HYPHEN_HALF_MIN_COUNT | 2 | W-52 | |
| HYPHEN_BOOK_WORD_EVIDENCE_MIN | 0.25 | W-52 | |
| BULLET_MAX_CHARS | 6 | W-62 | |
| HANGING_INDENT_TOL | 0.5 local em | W-63 | |
| TABLE_MIN_ROWS | 3 | W-65 | |
| TABLE_ALIGN_TOL | 0.5 em | W-65 | |
| TABLE_MAX_PROSE_FRACTION | 0.3 | W-65 | |
| TABLE_RENDER_DPI | 200 | W-65 | |
| TABLE_LABEL_MAX_WORDS | 4 | W-65 | round A |
| GRID_SOLO_CROSS | 0.3 of rows | W-117 | round A |
| SCENE_SYMBOL_MAX | 10 | W-68 | |
| ORNAMENT_MAX_EM | 6 | W-69 | |
| SCENE_GAP_PP | 1.3 | W-70 | |
| MATHS_STATEMENTS_MIN | 3 | W-1449 | new in WP-DW |
| FLOAT_SENTENCE_MAX_BLOCKS | 3 | W-1456 | new in WP-DW |
| CAPTION_RUN_ON_STEP | 2 × size | W-1457 | new in WP-DW |
| NOTE_MATCH_MIN | 0.6 | W-73 | |
| TOC_MIN_ENTRIES / TOC_MIN_FRACTION | 5 / 0.5 | W-77 | |
| CONTENTS_MATCH_MIN | 0.6 of entries | W-77, W-102 | |
| BACKGROUND_AREA | 0.9 | W-79 | |
| MIN_IMAGE_PX / MIN_IMAGE_AREA | 16 px / 0.002 | W-79 | |
| RULE_ASPECT | 20 | W-79 | |
| MAX_IMAGE_PX | 2048 | W-80 | |
| CAPTION_MAX_GAP_LP | 2 | W-81 | |
| COVER_IMAGE_AREA | 0.8 | W-82 | |
| COVER_RENDER_PX | 1600 (long side) | W-82 | |
| COVER_MAX_WORDS | 40 | W-82 | |
| UNSPACED_WORD_CHARS | 5 | W-82, W-2095 | WP-G round 2; in scripts.ts |
| CJK_WORD_CHARS | 2 | W-2095 | |
| PHRASE_SPACE_MIN_EM | 0.07 | W-2097 | over the line's letter-spacing |
| LETTER_GAPS_MIN | 3 | W-2097 | |
| SHOWN_RENDER_PX / SHOWN_GRID | 600 px (long side) / 16 cells | W-132 | |
| SHOWN_CELL_DIFF / SHOWN_MAX_CELLS | 0.25 grey (also the least stretch span) / 0.1 of the content cells | W-132 | content cells, stretch: review round |
| SHOWN_CHROMA_DIFF | 0.1 colourfulness (max − min channel) | W-132 | review round |
| BLANK_SPREAD / BLANK_MAX_MARKED | 0.05 (any channel, from the box's own paper) / 0.005 of the pixels | W-132 | pale-picture round |
| BLANK_RING | 3 px of the check drawing, just outside the box | W-132 | second review |
| FILL_MAX_OFF | 0.0004 of the picture's pixels off its main colour (fills measure 0; the sparsest micrograph 0.0008) | W-132 | second review |
| CROP_INK_BESIDE_TEXT | 0.5 of a crop's ink outside the page's text lines (text panels 0.2–0.43; maps and photos 0.6–0.99) | W-134 | WP-F round |
| MIN_RETENTION | 0.97 | W-83 | |
| MAX_BROKEN_JOIN_FRACTION | 0.1 | W-84 | changed in paper round, was 0.05 |
| ORDER_MAX_BROKEN_FRACTION | 0.03 | W-84 | WP-G round 2 |
| FLOAT_RENDER_SCALE / FLOAT_MAX_RENDER_PX / FLOAT_PAD_PT | 3 px/pt / 2400 / 2 | W-114 | paper round |
| FLOAT_ZOOM_PX / FLOAT_ZOOM_MAX_AREA | 2048 px / 1 000 000 px² | W-114 | X4 round, fourth pass |
| FLOAT_CLUSTER_GAP_EM / FLOAT_MIN_PATHS | 0.8 / 4 | W-114 | paper round |
| FLOAT_MIN_WIDTH_EM / FLOAT_MIN_HEIGHT_EM / FLOAT_LABEL_REACH_LP | 4 / 2 / 1.2 | W-114 | paper round |
| FLOAT_TINT_THIN_EM | 0.35 | W-114, W-27 | WP-B |
| EQUATION_MATH_FRACTION / EQUATION_MIN_INSET_EM / EQUATION_JOIN_LP | 0.3 / 1.5 / 1.15 | W-92 | paper round |
| SCRIPT_RATIO / SCRIPT_DROP | 0.7 / 0.15 | W-127 | X4 round |
| REFERENCE_MIN_ENTRIES | 3 | W-115 | paper round |
| STRUCTURE_MIN_PAGES | 60 | W-85 | |
| MAX_FILE_KB / MIN_FILE_KB | 260 / 5 | W-86 | |
| SCAN_PAGE_MAX_FRACTION | 0.2 | W-91 | |
| GARBLE_MAX_FRACTION | 0.02 | W-92 | |
| MIN_LETTER_FRACTION | 0.6 | W-92 | |
| MATH_PAGE_MAX_FRACTION / MATH_CHAR_PAGE_FRACTION | 0.15 / 0.05 | W-92 | WP-Q: also the after-float share of maths outside sentences (was × 3 of all maths) |
| SLIDE_MIN_PAGES / SLIDE_MAX_WORDS / SLIDE_MIN_TEXT_SIZE | 3 / 100 / 0.028 of the page height | W-93 | round A |
| SLIDE_ASPECT_TOL / SLIDE_TITLE_RATIO / SLIDE_MIN_TITLED | 0.05 / 1.2 / 0.2 | W-93 | round A |
| UNLISTED_MIN_HEADS / UNLISTED_SHARE / UNLISTED_MIN_WORDS | 3 / 0.75 / 12 | W-2012 | WP-HD |
| CONTENTS_TITLE_LETTERS / PULLED_MIN_WORDS | 12 / 5 | W-2012 | WP-HD |
| CELL_GAP_EM / CELL_TEXT_LINES / TABLE_HEAD_CELLS | 1.5 / 2 / 3 | W-2012 | WP-HD |
| GAP_MAX_NUMBERS / ELSEWHERE_MIN_LETTERS | 3 / 8 | W-2013, W-2010 | WP-HD |
| WALL_CAP_MS | 1 hour | W-94, W-1880 | the default of `wallCapMs`; WP-GP (it replaced the CPU budget per page) |
| ISBN_SCAN_FRONT_PAGES / ISBN_SCAN_BACK_PAGES | 8 / 3 text pages | W-99 | |
| ISBN_LIST_PAGE_MIN | 3 different ISBNs | W-99 | |
| LANG_SAMPLE_WORDS | 5000 | W-100 | |
| LANG_MIN_STOPWORD_FRACTION | 0.15 of tokens | W-100 | |
| LANG_MIN_MARGIN | 1.5 × runner-up | W-100 | |
| NAV_MAX_DEPTH | 3 | W-101 | matches MAX_HEADING_LEVELS |
| CONTENTS_PAGE_TOL | 1 page | W-102 | |
| LINK_RECT_OVERLAP | 0.5 of run area | W-103 | |
| LINK_DEST_Y_TOL | 0.5 LP | W-103 | |
| BODYMATTER_MAX_FRACTION | 0.25 of text | W-105 | |
| SMALLCAPS_MIN_RATIO / SMALLCAPS_MAX_RATIO | 0.6 / 0.85 | W-109 | |
| GLYPH_MAP_MIN_WORDS | 50 | W-108 | |
| GLYPH_MAP_LEXICON_MIN | 0.8 | W-108 | |
| REPORT_MAX_WARNINGS | 200 | W-111 | |
| VERTICAL_CHAIN_MIN | 4 glyphs | W-03 | language round |
| VERTICAL_STEP_MAX | 1.3 local em | W-03 | language round |
| BROKEN_MIN_CHARS | 200 | W-121 | language round |
| BROKEN_MATRA_PER_1K | 3 per 1000 Devanagari characters | W-121 | language round |
| ZERO_WIDTH_LETTERS_PER_1K | 20 per 1000 letters | W-121 | language round |
| PICTURED_PAGES_MAX_FRACTION | 0.5 of the pages with text | W-450 | WP-V |
| ORDER_PAGE_MIN_BROKEN | 10 pairs of prose lines | W-450 | WP-V: measured on dev and wide |
| ORDER_PAGE_SCRAMBLED_FRACTION | 0.1 of the page's pairs of prose lines | W-450 | WP-V |
| ORDER_PAGE_SERIOUS_BROKEN | 8 pairs of prose lines | W-450 | WP-V: the judge's serious page, for books W-84 gives up on |
| PROSE_LINE_WORDS | 4 words | W-450 | WP-V: the judge's word-order test reads 4 words each side |
| PAGE_PICTURE_PAD_PT | 6 pt | W-450 | WP-V |
| LEGACY_LATIN_MIN_FRACTION | 0.5 of letters | W-121 | language round |
| LEGACY_ODD_WORD_MIN_FRACTION | 0.05 of Latin words | W-121 | language round |
| SIX_INCH charsPerLine | 52 characters | W-135 | measured: KOReader at 758 × 1024 sets 52–55 body characters a line |
| TABLE_FONT_SCALE | 0.9 | W-135 | narrow EPUB (tables are set 0.9 em) |
| COLUMN_SOFT_CHARS / COLUMN_GAP_CHARS | 8 / 1.5 characters | W-135 | narrow EPUB |
| SMALL_TABLE_FONT_SCALE | 0.75 | W-135 | (WP-T): smallest size a 6-inch screen still reads at body 11 pt (8 pt) |
| SHORT_CELL_CHARS | 16 characters (2 × COLUMN_SOFT_CHARS) | W-135 | WP-T |

---

## 4. Test fixtures

Each fixture is a small generated or real PDF page set, together with the expected EPUB
fragment. Assert both "should" and "should not".

**Characters and lines (W-04…W-13)**
- *Ligatures and spaces:* a line "ﬁnal ofﬁce" with the words as separate pdf.js items and no
  space items. Expected: "final office".
- *Tight justified line:* word gaps of 0.18 em. Expected: spaces inserted, and none inside words
  with kerning gaps of 0.05 em.
- *Fake bold:* a heading drawn twice, offset by 0.3 pt. Expected: one copy, marked bold.
- *Letter-spaced title:* "C H A P T E R   O N E". Expected: "CHAPTER ONE", recognised as a
  heading.
- *Drop cap:* a 3-line drop "T" with "he morning was cold". Expected: "The morning was cold",
  in one paragraph.
- *Superscript at line start:* a line beginning with a raised "12" followed by body text.
  Expected: `<sup>12</sup>` with the rest unmarked.
- *Subscript:* "H₂O" drawn as H, a small lowered 2, O. Expected: `H<sub>2</sub>O`.
- *RTL:* a Hebrew line drawn in visual order. Expected: logical order.

**Furniture (W-17…W-22)**
- *Number-only footer:* "47" centred at the foot of every page. Expected: removed.
- *Changing running heads:* the book title on even pages and the chapter title on odd pages,
  with numbers. Expected: removed.
- *Chapter title as running head, no numbers:* the same text on 15 consecutive pages, then a
  new title. Expected: removed. The chapter opening page's real title, at a different position,
  is kept.
- *Roman front-matter numbers:* "iv", "v", "vi" in footers. Expected: removed.
- *Chapter-opening page that starts lower:* body text sits where other pages have headers.
  Expected: the body text is kept (no band cut).
- *Numbered paragraphs at the page top:* "1. The parties agree…". Expected: kept.
- *Logo image on every page, and a "Licensed to x@y" footer.* Expected: both removed.

**Reading order (W-23…W-27)**
- *Two columns drawn right column first.* Expected: left column, then right.
- *Two columns with a full-width title and a full-width figure caption in the middle.*
  Expected: title, columns above the caption, caption, columns below.
- *Table-like page with 3 narrow columns of numbers.* Expected: not split into columns.
- *Tagged PDF with correct order* (expected: tree order kept), and *tagged PDF where every line
  is a P* (expected: paragraphs rebuilt).

**Paragraphs (W-34…W-41)**
- *Indented fiction:* the first lines are indented, and one paragraph ends with a full last line.
  Expected: the break is detected from the indent.
- *Block-style non-fiction:* no indents, extra space between paragraphs. Expected: breaks
  detected from the gap.
- *Short line ending in a comma:* followed by a margin line. Expected: joined.
- *Short line ending "said."* where the next word would have fitted. Expected: a paragraph
  break.
- *Dialogue:* `”` at a line end, `“` on the next line. Expected: a break.
- *Poem:* four short lines without final punctuation. Expected: one paragraph with `<br/>`.
- *Block quote* inset on both sides. Expected: `<blockquote>`.
- *Code listing* in Courier with indentation. Expected: `<pre>` with the indentation kept.
- *Double-spaced manuscript* (LP = 2 × size). Expected: normal paragraphs, not one per line.

**Cross-page (W-47…W-49)**
- *Sentence continues on the next page.* Expected: one paragraph, with a page marker inside it.
- *Page ends with "…he said." on a full line, and the next page starts unindented in an indented
  book.* Expected: joined (the line had no room).
- *Page ends with a sentence; the next page starts indented.* Expected: not joined.
- *Paragraph interrupted by a full-page plate.* Expected: joined, with the figure placed after it.
- *Page with footnotes, and a sentence continuing on the next page.* Expected: joined, with the
  notes removed from the flow.
- *Accented continuation* ("é" lowercase start). Expected: joined.

**Hyphenation (W-50…W-53)**
- "beauti-" / "ful", with "beautiful" elsewhere. Expected: "beautiful".
- "heaven-sent" mid-line. Expected: unchanged.
- "heaven-" / "sent" at a line end with "heaven-sent" mid-line elsewhere. Expected:
  "heaven-sent".
- "Anglo-" / "Saxon". Expected: "Anglo-Saxon".
- "re-" / "examine" with no evidence either way, where "re" is not a word. Expected:
  "reexamine". This is a known risk; see Q-03.
- "self-" / "aware" with "self" and "aware" both frequent. Expected: "self-aware".
- A soft hyphen at a line end. Expected: joined.
- A hyphen at a page end. Expected: resolved like a line end.
- An em dash at a line end in an unspaced-dash book. Expected: no space.

**Headings (W-42…W-46, W-54…W-58)**
- *Outline with chapter entries; the heading is in the middle of the page.* Expected: the nav
  points at the heading anchor, not the page top.
- *No outline:* "CHAPTER ONE" centred at 14 pt, body 11 pt, over 20 chapters, plus a book title
  at 24 pt on page 1. Expected: chapters become h1, and the title is a `title-page` paragraph.
- *Parts and chapters:* "PART I" at 18 pt × 3 and chapter titles at 14 pt × 30. Expected: h1
  parts, h2 chapters.
- *"Chapter 3" plus "The Storm" on two lines.* Expected: one heading; the nav label is
  "Chapter 3: The Storm".
- *"Part of the problem was…" as a short paragraph.* Expected: not a heading.
- *A centred short line on a page that started mid-sentence.* Expected: not a heading.
- *A body-size centred "1" after a short page.* Expected: a chapter heading.
- *Partial outline* (every other chapter missing). Expected: the missing chapters are found
  through their style key.

**Styles (W-59…W-61)**
- Font names "ABCDEF+Minion-It", "GaramondPremrPro-Smbd", "Helvetica-BoldOblique",
  "CMTI10", "CourierNewPSMT", "Lato-Medium". Expected: italic, bold, bold+italic, italic, mono,
  regular.
- *An italic word followed by a space and another italic word.* Expected: one `<i>` span.
- *A wholly italic epigraph.* Expected: the paragraph wrapped in `<i>`, with class small if
  smaller.
- *"and/or" in body text.* Expected: unchanged.

**Lists (W-62…W-64)**
- *A bulleted list with wrapped items and hanging indents.* Expected: `<ul>` with the wrapped
  lines joined.
- *A numbered list of 1–12 spanning a page break.* Expected: one `<ol>`.
- *"I went home." at the start of a paragraph.* Expected: not a list item.
- *"3 cups flour" in a recipe line.* Expected: not a list item.
- *Nested bullets (two indent levels).* Expected: nested lists.

**Scene breaks (W-68…W-70)**
- `* * *` centred. Expected: `<p class="scene">* * *</p>`.
- *A fleuron image between paragraphs.* Expected: a scene break, even though it repeats.
- *A 2-line blank gap mid-page.* Expected: `<hr class="scene-gap"/>`.
- *A gap before a heading.* Expected: no scene break.

**Footnotes (W-33, W-71…W-76)**
- *A page with superscript markers 1 and 2 and two small notes at the foot.* Expected: two
  noteref links and two asides in the chapter file.
- *A note continuing on the next page.* Expected: one aside.
- *Symbol notes* (`*`, `†`). Expected: linked.
- *A small-print epigraph at the bottom of a chapter-opening page, with no markers.* Expected:
  kept as text after validation fails.
- *"In 1984 he wrote" with a note "1" on the page.* Expected: only a true superscript links.

**Images, tables, cover, contents (W-65…W-67, W-77…W-82)**
- *Page 1 is a full-page cover image.* Expected: cover set, and page 1 not in the flow.
- *Page 1 with only a typographic title and author.* Expected: rendered cover, text dropped.
- *A figure with "Figure 3. Map of …" below it.* Expected: `<figure>` with `<figcaption>`.
- *A tinted background rectangle image behind text.* Expected: dropped.
- *A 4×5 table of figures.* Expected: a snapshot image with the text as alt, or unjoined rows
  when no renderer is available.
- *A printed contents page with leader dots.* Expected: replaced by a linked page when the
  entries match, or dropped otherwise.
- *An index page.* Expected: one paragraph per entry.

**Assembly and metadata (W-86…W-90)**
- *A 300 KB chapter.* Expected: split at a scene break near the middle.
- *Title "Microsoft Word - draft_v3.doc".* Expected: the title taken from page 1 text instead.
- *ISBN on the copyright page with a valid checksum.* Expected: an extra identifier.
- *PDF with page labels "i…xii, 1…300".* Expected: a page-list using those labels.

**Book-level extras (W-97…W-113)**
- *Caller metadata versus PDF Info:* caller title "The Storm", PDF title "Microsoft Word -
  storm_v3.docx". Expected: "The Storm", source `caller`.
- *No caller metadata, junk PDF title "Untitled" and author "Administrator".* Expected: title
  from page 1 text, no author, both recorded in the report.
- *Series:* `{ name: "The Lantern Isles", index: 2.5 }`. Expected: `belongs-to-collection` with
  `group-position` 2.5, and `calibre:series` / `calibre:series_index` = "The Lantern Isles" / "2.5";
  EPUBCheck clean.
- *Authors with roles and sort names:* an author and a translator. Expected: two `dc:creator`
  elements with `role` `aut` and `trl` and `file-as` only where given; no `opf:role` attributes.
- *Copyright page with an eISBN and a hardcover ISBN.* Expected: the eISBN as `dc:identifier`,
  both in the report.
- *Only a paperback ISBN.* Expected: `dc:source` = `urn:isbn:…`, no ISBN identifier.
- *ISBN with a wrong check digit.* Expected: not used; `isbn-bad-checksum` warning.
- *An ISBN-10.* Expected: written as the equivalent ISBN-13.
- *"Also by" page at the back with five ISBNs.* Expected: none used.
- *French novel whose PDF /Lang is "en-US".* Expected: `fr`, with `xml:lang="fr"` on every XHTML
  file.
- *Nav target:* a chapter heading halfway down a page. Expected: the nav href's fragment is the
  `id` on the `<h1>` itself.
- *Outline with three levels and an h3 directly under an h1 without an outline.* Expected: nested
  nav; the h3 at depth 2.
- *Printed contents page, no outline, with page labels i–xii then 1–300.* Expected: entries link
  to the matching chapters by page number; no leader dots or numbers in the link text.
- *Printed contents page where only 2 of 10 entries match.* Expected: page dropped, reported.
- *PDF with internal cross-reference links and a web link.* Expected: the cross-reference lands
  on the target paragraph's id; the web link is an `<a href="https://…">`; a `javascript:` link
  is dropped with its text kept.
- *Footnote markers linked in the PDF but not superscript.* Expected: linked as pop-up notes.
- *Page list:* a 20-page PDF with labels. Expected: 20 page-list entries in nav and NCX, labels
  as printed, markers invisible, one marker before a word that was joined across a page break.
- *Landmarks:* title page, copyright, dedication, contents, then "Chapter One". Expected:
  cover and toc landmarks only (no bodymatter, no guide `text` reference); the "Chapter One"
  file's section is `bodymatter`, the earlier ones `frontmatter`.
- *Stylesheet:* any converted book. Expected: no `font-size`, `font-family`, `line-height`,
  `text-indent` or margin rules on `body`, `p` or headings; no inline `style` except image width.
- *Drop cap with small caps:* a large "T" beside a line starting "HE MORNING" in small caps.
  Expected: `T<span class="small-caps">HE MORNING</span>…`, one paragraph, no heading.
- *Drop cap "A" before "long time ago".* Expected: "A long time ago" (space kept).
- *Font without ToUnicode whose glyph names are standard.* Expected: correct text; garble score
  unaffected.
- *Font without ToUnicode or glyph names.* Expected: counted as garbled; give up if over the
  threshold.
- *"ﬁ" ligature glyphs.* Expected: "fi"; counted in the report.
- *Dead link:* a PDF link to a page that W-82 removed. Expected: retargeted or unwrapped by W-110,
  never dead.
- *Report:* a book with footnotes and a dropped contents page. Expected: counts and the skipped
  page with its reason; a give-up run returns `gaveUp` with a report.
- *`updateEpubMetadata`* on a converted book: new title, series and cover. Expected: only the OPF,
  NCX and cover files change; `pub-id` and every chapter file are byte-identical; EPUBCheck
  clean; running it twice gives the same bytes.

**Give up (W-91…W-94)**
- *A scanned book with an OCR layer.* Expected: give up (scan).
- *Fonts without Unicode mapping (PUA text).* Expected: give up (garbled).
- *A LaTeX maths paper.* Expected: give up (maths).
- *A magazine spread.* Expected: give up (layout).
- *A novel with one image-only map page.* Expected: success, with the map as a figure.
- *The same PDF with a clock that runs a thousand times too fast.* Expected: the same bytes (W-1880).
- *A report whose tables are set in the system's symbol font.* Expected: success (W-1881).
- *The contents pages of a book, as a file of their own.* Expected: success, with the page
  numbers (W-1882).

---

## 5. Open questions for the side-by-side trial

**Q-01 Space threshold.** Is a fixed 0.15 em gap (W-08) enough on tight justified pdf.js output,
or do we need a per-line adaptive threshold (between the two clusters of gaps on the line)?
Measure run-together words on 10 justified books.

**Q-02 Paragraph signals.** Does "sentence end + room" (W-36e) over-split ragged-right books
where a sentence happens to end near the margin? The alternative is to require a second signal,
such as an indent or gap, in books that have one. Compare against a page-width gate (join when
the last line is wider than 0.45 of the page) on the same books.

**Q-03 Hyphenation fallback.** With no book evidence, W-52 step 5 keeps the hyphen when both
halves are words ("car-pet" would stay hyphenated) and otherwise joins. Should we add Liang
hyphenation patterns per language (about 30 KB gzipped for English)? They would answer "is this
a legal syllable break?": a break that is not a legal hyphenation point is likely a real
compound. Measure errors per 10,000 line-end hyphens with and without patterns.

**Q-04 Column method.** A gutter histogram (chosen) or recursive whitespace cuts?
Cuts handle sidebars and figures beside text better. Gutters are simpler and validated. Trial
on 5 two-column non-fiction books.

**Q-05 Tables.** Snapshot images (chosen) or a simple `<table>` when the grid is clean (every row
has the same cell count and no spanning)? Check readability on Kindle Paperwhite and Kobo
Clara.

**Q-06 Endnotes.** Should we link superscripts to a back-matter Notes chapter, which needs the
numbering to restart per chapter, or leave them unlinked (chosen for version 1)?

**Q-07 OCR'd scans.** Give up (chosen) or accept when the OCR layer passes the garble check and
the paragraph health checks? Many public-domain PDFs are OCR'd scans.

**Q-08 Sidebars.** Is W-27 worth it in version 1, or should sidebars stay inline? Trial on
textbook-style non-fiction.

**Q-09 No-structure books.** For a long book with no outline and no detected headings, should we
give up or ship with size-only file splits? It is readable but has no chapters in the nav.

**Q-10 Gap scene breaks at page boundaries.** A scene gap that falls on a page break is
invisible. Should we infer one when a full page ends a sentence and the next page starts
unindented in an indented book, or accept the miss (chosen)?

**Q-11 Language detection.** Are our own stop-word lists (W-100) enough, or should we bundle a
small permissively licensed trigram detector for short or mixed-language books? Measure on the
corpus plus 20 short non-English books, and weigh the bundle size.

**Q-12 Found ISBNs.** Should a discovered ISBN (W-99) be written into the EPUB at all, or only
reported for the host app to confirm? Writing it helps readers that look up covers; a wrong one
misleads them.

**Q-13 Paragraph separation without CSS.** With no indent or margins from us (W-106), does every
target reader (KOReader, Kobo, Kindle via Send to Kindle, Apple Books) still separate paragraphs
visibly by default? If one does not, consider a single `p + p { text-indent: 1em }` default that
readers can override.

**Q-14 Body-matter start.** Should Foreword and Preface count as body matter (W-105) when they are
by the author, and how would we tell?

**Q-15 Footnote asides on readers without pop-ups.** Should we hide `epub:type="footnote"` asides
with CSS (W-106), or leave them visible (chosen; since the KOReader review they sit in the
non-linear notes file, W-75)?

**Q-16 Image drop caps.** Is it worth recovering the letter of an image drop cap (W-107) by
checking candidate letters against the book lexicon, or is the inline image good enough?

**Q-17 Notes file vs same-file notes.** *(Added after KOReader review.)* W-75 now puts every
note in one non-linear notes file, which KOReader shows once both as a pop-up and as an in-page
footnote. Apple Books and Kobo pop-ups were designed around same-file asides: check that they
still open cross-file notes as pop-ups, and that readers which ignore `linear="no"` do not show
the notes file in the middle of the reading order.
